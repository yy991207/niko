import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '../database'
import { artifacts, chatMessages, learningSessions, mistakeRecords } from '../database/schema'
import {
  type AudioReadyPayload,
  type InteractionResult,
  type InteractionStagePayload,
  type LessonErrorPayload,
  type UserEvent,
} from '@shared/schemas/ipc'
import { AgentServerEvent } from '@shared/schemas/agent.schema'
import type { AgentSender } from '../agent/sender'
import {
  InteractiveQuizBlockSchema,
  LessonBlockSchema,
  NarrationSchema,
  VoiceScriptSchema,
  splitVoiceScript,
  type InteractiveQuizBlock,
  type LessonBlock,
} from '@shared/schemas/lesson.schema'
import { LessonError, completeText, extractJson, type ChatConfig } from '../agent/client'
import {
  buildCheckpointRetryMessages,
  buildExplainMessages,
  buildFeynmanMessages,
  buildQuestionAnswerMessages,
  buildQuizExplainMessages,
  buildQuizReplayMessages,
  buildSimplerReplyMessages,
  buildUserInputMessages,
  buildVariantQuizMessages,
} from '../teaching/prompt'
import { getPlainApiKey, getSettingsDTO } from './settings'
import { buildSpeechText, isNarrationSection } from './speechScript'
import { synthesizeSpeech } from './speech'
import { cachePrebuiltAudio, readPrebuiltAudio } from './audioPrebuild'
import { createRuntime, getRuntime, type SessionRuntime } from './lessonState'
import { appendChatMessage, listSessionArtifacts } from './library'
import { startLesson } from './lesson'
import { logger } from '../logger'
import { textToSpeech } from '@shared/utils/text'

const ReplySchema = z.object({
  text: z.string(),
  voice_script: VoiceScriptSchema.default(''),
})

// 每道原始小测题最多生成的变式题数量，防止连续答错时无限出题
const MAX_VARIANT_ROUNDS = 3

type Reply = z.infer<typeof ReplySchema>

// 发送答疑阶段进度事件，前端据此显示两段 loading
function sendStage(sender: AgentSender, sessionId: string, stage: InteractionStagePayload['stage']): void {
  if (sender.isDestroyed()) return
  sender.send(AgentServerEvent.interactionStage, { session_id: sessionId, stage }, sessionId)
}

// 答疑语音直接朗读页面显示的回答文字，仅做 markdown/LaTeX 口语化转换，保证所见即所听
async function sendReplyAudio(
  sender: AgentSender,
  runtime: SessionRuntime,
  reply: Reply,
  blockId: string | null
): Promise<void> {
  const spokenText = textToSpeech(reply.text)
  // 文本已生成完成，进入语音阶段
  sendStage(sender, runtime.sessionId, 'text_done')
  if (!spokenText) {
    sendStage(sender, runtime.sessionId, 'voice_done')
    return
  }
  try {
    const settings = await getSettingsDTO()
    const audio: AudioReadyPayload = await synthesizeSpeech(
      spokenText,
      settings.ttsVoice,
      settings.speechRate,
      blockId,
      null,
      'temp'
    )
    if (!sender.isDestroyed()) {
      sender.send(AgentServerEvent.lessonAudioReady, audio, runtime.sessionId)
    }
  } catch (err) {
    logger.error('Speech', '答疑语音合成失败', err)
    if (!sender.isDestroyed()) {
      const payload: LessonErrorPayload = {
        code: 'TTS_FAILED',
        message: '语音暂时没合成出来，不影响看文字，点「重试语音」再试一次',
        session_id: runtime.sessionId,
        block_id: blockId,
        retry_text: spokenText,
      }
      sender.send(AgentServerEvent.lessonError, payload, runtime.sessionId)
    }
  }
  sendStage(sender, runtime.sessionId, 'voice_done')
}

// 实时讲解语音：把展示文字转口语后用临时通道合成并推送（题目讲评、重讲等）
async function sendLiveAudio(
  sender: AgentSender,
  runtime: SessionRuntime,
  text: string,
  blockId: string | null,
  section: string | null = null
): Promise<void> {
  const spoken = textToSpeech(text)
  if (!spoken.trim()) return
  try {
    const settings = await getSettingsDTO()
    const audio: AudioReadyPayload = await synthesizeSpeech(
      spoken,
      settings.ttsVoice,
      settings.speechRate,
      blockId,
      section,
      'temp'
    )
    if (!sender.isDestroyed()) {
      sender.send(AgentServerEvent.lessonAudioReady, audio, runtime.sessionId)
    }
  } catch (err) {
    logger.error('Speech', '实时讲解语音合成失败', err)
    if (!sender.isDestroyed()) {
      const payload: LessonErrorPayload = {
        code: 'TTS_FAILED',
        message: '语音暂时没合成出来，不影响看文字，点「重试语音」再试一次',
        session_id: runtime.sessionId,
        block_id: blockId,
        retry_text: spoken,
      }
      sender.send(AgentServerEvent.lessonError, payload, runtime.sessionId)
    }
  }
}

export async function loadChatConfig(): Promise<ChatConfig> {
  const settings = await getSettingsDTO()
  const apiKey = await getPlainApiKey()
  if (!settings.baseUrl || !settings.modelName || !apiKey) {
    throw new LessonError('NOT_CONFIGURED', '请先在设置中配置大模型接口地址、API Key 与模型名称')
  }
  return { baseUrl: settings.baseUrl, apiKey, model: settings.modelName }
}

function sendAudio(
  sender: AgentSender,
  runtime: SessionRuntime,
  voiceScript: string,
  blockId: string | null,
  section: string | null = null,
  retryText?: string
): void {
  if (!voiceScript.trim()) return
  void (async () => {
    try {
      const settings = await getSettingsDTO()
      const audio: AudioReadyPayload = await synthesizeSpeech(
        voiceScript,
        settings.ttsVoice,
        settings.speechRate,
        blockId,
        section
      )
      if (!sender.isDestroyed()) {
        sender.send(AgentServerEvent.lessonAudioReady, audio, runtime.sessionId)
      }
    } catch (err) {
      logger.error('Speech', '交互语音合成失败', err)
      if (!sender.isDestroyed()) {
        const payload: LessonErrorPayload = {
          code: 'TTS_FAILED',
          message: '语音暂时没合成出来，不影响看文字，点「重试语音」再试一次',
          session_id: runtime.sessionId,
          block_id: blockId,
          retry_text: retryText ?? voiceScript,
        }
        sender.send(AgentServerEvent.lessonError, payload, runtime.sessionId)
      }
    }
  })()
}

function parseNarration(json: string) {
  try {
    return NarrationSchema.parse(JSON.parse(json))
  } catch {
    return []
  }
}

// 重听整张卡片：优先读取产物预生成的音频，播放时逐段高亮
async function sendBlockAudio(
  sender: AgentSender,
  runtime: SessionRuntime,
  block: LessonBlock | InteractiveQuizBlock
): Promise<void> {
  if (!runtime.artifactId) return
  const row = getDb().select().from(artifacts).where(eq(artifacts.id, runtime.artifactId)).get()
  const narration = parseNarration(row?.narrationJson ?? '[]')
  const indexes = narration
    .map((segment, index) => ({ segment, index }))
    .filter(({ segment }) => segment.block_id === block.block_id)
  if (indexes.length === 0) return
  const blockSegments = indexes.map(({ segment }) => segment)
  const firstContent = blockSegments.find((segment) => !isNarrationSection(segment.section))
  const settings = await getSettingsDTO()
  for (const { segment, index } of indexes) {
    let audio = readPrebuiltAudio(runtime.artifactId, index)
    if (!audio) {
      // 旧缓存缺少标题与区块标签，按新讲稿即时合成并写回缓存
      try {
        const speech =
          segment.speech ??
          buildSpeechText(block, segment.section, segment.text, segment === firstContent)
        audio = await synthesizeSpeech(
          speech,
          settings.ttsVoice,
          settings.speechRate,
          block.block_id,
          segment.section,
          'temp'
        )
        cachePrebuiltAudio(runtime.artifactId, index, audio)
      } catch (err) {
        logger.error('Speech', '卡片重听语音合成失败', err)
        continue
      }
    }
    if (!sender.isDestroyed()) {
      sender.send(
        AgentServerEvent.lessonAudioReady,
        {
          ...audio,
          block_id: block.block_id,
          section: segment.section,
          source: 'temp',
        },
        runtime.sessionId
      )
    }
  }
}

function blockContext(block: LessonBlock | InteractiveQuizBlock | undefined): string {
  if (!block) return ''
  return JSON.stringify(block.content)
}

// 当前会话关联的全部产物卡片内容：供答疑/换讲法时的 Agent 按学生要求查看（不含讲稿）。
// 当前产物用内存运行时的实时卡片，其余产物用数据库已落库卡片，保证通过「+」新加的产物也能看到。
function artifactContext(runtime: SessionRuntime): string {
  const linked = listSessionArtifacts(runtime.sessionId)
  const buildPart = (title: string, blocks: LessonBlock[]): string => {
    if (blocks.length === 0) return ''
    const cards = blocks
      .map(
        (block, index) =>
          `【卡片${index + 1}】${block.title}（${block.type}）\n${JSON.stringify(block.content)}`
      )
      .join('\n\n')
    return `《${title}》\n${cards}`
  }

  const parts: string[] = []
  const currentBlocks = [...runtime.blocks.values()]
  // 关联列表查不到时用章节名兜住标题，保证当前产物内容不因列表数据缺失而丢失
  const currentTitle = linked.find((item) => item.id === runtime.artifactId)?.title ?? runtime.chapter
  if (currentTitle) {
    const part = buildPart(currentTitle, currentBlocks)
    if (part) parts.push(part)
  }
  for (const art of linked) {
    if (art.id === runtime.artifactId) continue
    const row = getDb().select().from(artifacts).where(eq(artifacts.id, art.id)).get()
    if (!row) continue
    let blocks: LessonBlock[] = []
    try {
      blocks = z.array(LessonBlockSchema).parse(JSON.parse(row.blocksJson))
    } catch {
      blocks = []
    }
    const part = buildPart(art.title, blocks)
    if (part) parts.push(part)
  }
  return parts.join('\n\n')
}

function findBlock(
  runtime: SessionRuntime,
  blockId: string | null
): LessonBlock | InteractiveQuizBlock | undefined {
  if (!blockId) return undefined
  return runtime.variants.get(blockId) ?? runtime.blocks.get(blockId)
}

// 历史会话没有内存运行时，从数据库恢复，保证旧会话仍可继续互动
function restoreRuntime(sessionId: string): SessionRuntime | undefined {
  const row = getDb()
    .select()
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  if (!row) return undefined
  let blocks: LessonBlock[] = []
  // 绑定产物的会话以产物卡片为最新数据源，避免多会话共用同一产物时卡片陈旧
  const artifactRow = row.artifactId
    ? getDb().select().from(artifacts).where(eq(artifacts.id, row.artifactId)).get()
    : undefined
  try {
    blocks = z.array(LessonBlockSchema).parse(JSON.parse(artifactRow?.blocksJson ?? row.blocksJson))
  } catch {
    blocks = []
  }
  const runtime = createRuntime(sessionId, row.subject, row.chapter, row.artifactId)
  for (const block of blocks) {
    runtime.blocks.set(block.block_id, block)
    if (block.type === 'INTERACTIVE_QUIZ') runtime.quizTotal++
  }
  return runtime
}

function checkMastered(runtime: SessionRuntime): boolean {
  return runtime.quizTotal > 0 && runtime.resolvedQuiz.size >= runtime.quizTotal
}

function updateSessionStatus(sessionId: string, mastered: boolean): void {
  if (!mastered) return
  getDb()
    .update(learningSessions)
    .set({ status: 'MASTERED', updatedAt: Date.now() })
    .where(eq(learningSessions.id, sessionId))
    .run()
}

async function generateVariant(
  runtime: SessionRuntime,
  original: InteractiveQuizBlock,
  signal?: AbortSignal
): Promise<InteractiveQuizBlock> {
  const config = await loadChatConfig()
  const chapterText = runtime.subject ? `${runtime.subject} ${runtime.chapter}` : runtime.chapter
  const raw = await completeText(
    config,
    buildVariantQuizMessages(chapterText, JSON.stringify(original)),
    // 所有题目创建统一走 quiz-authoring 技能规范
    { signal, skills: ['quiz-authoring'] }
  )
  try {
    const parsed = JSON.parse(extractJson(raw))
    const variant = InteractiveQuizBlockSchema.parse({ ...parsed, block_id: `v-${randomUUID().slice(0, 8)}` })
    runtime.variants.set(variant.block_id, variant)
    appendBlocksToArtifact(runtime, [variant])
    return variant
  } catch (err) {
    logger.error('Teaching', '变式题解析失败', err)
    throw new LessonError('PARSE_ERROR', '变式题生成失败，请重试')
  }
}

// 将新增卡片（变式题/补充练习题）追加到产物中，保证产物内容完整
function appendBlocksToArtifact(runtime: SessionRuntime, newBlocks: LessonBlock[]): void {
  if (!runtime.artifactId || newBlocks.length === 0) return
  const artifact = getDb()
    .select()
    .from(artifacts)
    .where(eq(artifacts.id, runtime.artifactId))
    .get()
  if (!artifact) return
  let blocks: LessonBlock[] = []
  try {
    blocks = z.array(LessonBlockSchema).parse(JSON.parse(artifact.blocksJson))
  } catch {
    blocks = []
  }
  const existingIds = new Set(blocks.map((b) => b.block_id))
  const toAdd = newBlocks.filter((b) => !existingIds.has(b.block_id))
  if (toAdd.length === 0) return
  const blocksJson = JSON.stringify([...blocks, ...toAdd])
  const now = Date.now()
  getDb()
    .update(artifacts)
    .set({ blocksJson, updatedAt: now })
    .where(eq(artifacts.id, runtime.artifactId))
    .run()
  getDb()
    .update(learningSessions)
    .set({ blocksJson, updatedAt: now })
    .where(eq(learningSessions.id, runtime.sessionId))
    .run()
}

async function askLlm(
  messages: { role: 'system' | 'user'; content: string }[],
  signal?: AbortSignal,
  onDelta?: (delta: string) => void
): Promise<Reply> {
  const config = await loadChatConfig()
  const raw = await completeText(config, messages, { signal, onDelta })
  try {
    return ReplySchema.parse(JSON.parse(extractJson(raw)))
  } catch (err) {
    logger.error('Teaching', '答疑内容解析失败', err)
    throw new LessonError('PARSE_ERROR', '答疑内容解析失败，请重试')
  }
}

export async function handleInteraction(
  event: UserEvent,
  sender: AgentSender,
  signal?: AbortSignal
): Promise<InteractionResult> {
  // 用户发言由前端即时写入会话，主进程只负责回复，避免重复
  const result = await handleInteractionCore(event, sender, signal)
  // 卡片类操作（重听/节奏/关怀/提示）只作用于右侧卡片，不写入中间聊天区
  const chatKinds = new Set([
    'EXPLANATION',
    'FEEDBACK_CORRECT',
    'FEEDBACK_WRONG',
    'HINT',
    'PACE_ACK',
    'REPLAY',
  ])
  if (result.text && chatKinds.has(result.kind)) {
    appendChatMessage(event.session_id, 'assistant', result.text)
  }
  getDb()
    .update(learningSessions)
    .set({ updatedAt: Date.now() })
    .where(eq(learningSessions.id, event.session_id))
    .run()
  return result
}

async function handleInteractionCore(
  event: UserEvent,
  sender: AgentSender,
  signal?: AbortSignal
): Promise<InteractionResult> {
  const runtime = getRuntime(event.session_id) ?? restoreRuntime(event.session_id)
  if (!runtime) {
    throw new LessonError('UNKNOWN', '学习会话不存在，请重新开始学习')
  }
  const blockId = event.active_block_id
  const block = findBlock(runtime, blockId)
  // 答疑类回复的原始文本增量经 WS 实时输出，并透传打断信号
  const ask = (messages: { role: 'system' | 'user'; content: string }[]): Promise<Reply> =>
    askLlm(messages, signal, (delta) => {
      sender.send(
        AgentServerEvent.lessonTextDelta,
        { delta, scope: 'interaction' },
        event.session_id
      )
    })

  switch (event.event_type) {
    case 'OPTION_CLICK': {
      const selected = event.payload.selected_key
      if (!selected) throw new LessonError('UNKNOWN', '未收到所选选项')
      if (!block || block.type !== 'INTERACTIVE_QUIZ') {
        throw new LessonError('UNKNOWN', '未找到对应的练习题')
      }
      const quiz = block as InteractiveQuizBlock
      const isVariant = runtime.variants.has(quiz.block_id)
      const correct = selected === quiz.content.correct_answer

      if (isVariant) {
        const mistakeId = runtime.variantToMistake.get(quiz.block_id)
        const originalQuizId = runtime.variantToQuiz.get(quiz.block_id)
        if (mistakeId) {
          const mistake = getDb()
            .select()
            .from(mistakeRecords)
            .where(eq(mistakeRecords.id, mistakeId))
            .get()
          if (mistake) {
            getDb()
              .update(mistakeRecords)
              .set({
                retryCount: mistake.retryCount + 1,
                isResolved: correct ? 1 : mistake.isResolved,
              })
              .where(eq(mistakeRecords.id, mistakeId))
              .run()
          }
        }
        if (correct) {
          if (originalQuizId) runtime.resolvedQuiz.add(originalQuizId)
          const mastered = checkMastered(runtime)
          updateSessionStatus(event.session_id, mastered)
          return { kind: 'FEEDBACK_CORRECT', text: '', voice_script: '', resolved: mastered }
        }
        // 答错不再自动出题，只记录错题重练次数；变式题由学生主动请求（VARIANT_REQUEST）
        return { kind: 'FEEDBACK_WRONG', text: '', voice_script: '', variant_quiz: null }
      }

      if (runtime.answered.has(quiz.block_id)) {
        return { kind: 'FEEDBACK_CORRECT', text: '', voice_script: '' }
      }
      runtime.answered.add(quiz.block_id)
      runtime.answeredCount++

      if (correct) {
        runtime.correctCount++
        runtime.resolvedQuiz.add(quiz.block_id)
        const mastered = checkMastered(runtime)
        updateSessionStatus(event.session_id, mastered)
        return { kind: 'FEEDBACK_CORRECT', text: '', voice_script: '', resolved: mastered }
      }

      // 答错：只写入错题本；不自动生成变式题，由答题页学生点按钮后再请求
      const mistakeId = randomUUID()
      getDb()
        .insert(mistakeRecords)
        .values({
          id: mistakeId,
          sessionId: event.session_id,
          chapter: runtime.subject ? `${runtime.subject} ${runtime.chapter}` : runtime.chapter,
          questionJson: JSON.stringify(quiz),
          wrongKey: selected,
          retryCount: 0,
          isResolved: 0,
          createdAt: Date.now(),
        })
        .run()
      runtime.quizToMistake.set(quiz.block_id, mistakeId)
      return { kind: 'FEEDBACK_WRONG', text: '', voice_script: '', variant_quiz: null }
    }

    case 'VARIANT_REQUEST': {
      // 学生主动要求生成同类变式题：按原题计数并受轮次上限限制
      if (!block || block.type !== 'INTERACTIVE_QUIZ') {
        throw new LessonError('UNKNOWN', '未找到要生成同类题的题目')
      }
      const quiz = block as InteractiveQuizBlock
      const isVariant = runtime.variants.has(quiz.block_id)
      const originalQuizId = isVariant
        ? (runtime.variantToQuiz.get(quiz.block_id) ?? quiz.block_id)
        : quiz.block_id
      const original = runtime.blocks.get(originalQuizId)
      const originalQuiz =
        original && original.type === 'INTERACTIVE_QUIZ'
          ? (original as InteractiveQuizBlock)
          : quiz
      const usedRounds = runtime.variantCounts.get(originalQuiz.block_id) ?? 0
      if (usedRounds >= MAX_VARIANT_ROUNDS) {
        return {
          kind: 'FEEDBACK_WRONG',
          text: '',
          voice_script: '',
          variant_quiz: null,
          variant_limit: true,
        }
      }
      const variant = await generateVariant(runtime, originalQuiz, signal)
      runtime.variantCounts.set(originalQuiz.block_id, usedRounds + 1)
      const mistakeId = isVariant
        ? runtime.variantToMistake.get(quiz.block_id)
        : runtime.quizToMistake.get(quiz.block_id)
      if (mistakeId) runtime.variantToMistake.set(variant.block_id, mistakeId)
      runtime.variantToQuiz.set(variant.block_id, originalQuiz.block_id)
      return {
        kind: 'FEEDBACK_WRONG',
        text: '',
        voice_script: '',
        variant_quiz: variant,
      }
    }

    case 'QUIZ_EXPLAIN': {
      // 学生主动要求讲解某道做过的题：结合所选选项生成语音讲解
      if (!block || block.type !== 'INTERACTIVE_QUIZ') {
        throw new LessonError('UNKNOWN', '未找到要讲解的题目')
      }
      const chapterText = runtime.subject ? `${runtime.subject} ${runtime.chapter}` : runtime.chapter
      const quizJson = JSON.stringify({
        title: block.title,
        question: block.content.question,
        options: block.content.options,
        correct_answer: block.content.correct_answer,
        analysis: block.content.analysis,
        attention: block.content.attention,
      })
      const selectedKey = event.payload.selected_key ?? null
      const reply = await ask(
        buildQuizExplainMessages(chapterText, quizJson, selectedKey, runtime.pace)
      )
      await sendReplyAudio(sender, runtime, reply, block.block_id)
      return { kind: 'EXPLANATION', text: reply.text, voice_script: reply.text }
    }

    case 'HINT_CLICK': {
      if (!block || block.type !== 'INTERACTIVE_QUIZ') {
        throw new LessonError('UNKNOWN', '当前卡片不是练习题')
      }
      const hint = (block as InteractiveQuizBlock).content.hint
      sendAudio(sender, runtime, hint, null)
      return { kind: 'HINT', text: hint, voice_script: hint }
    }

    case 'BLOCK_REPLAY': {
      if (!block) throw new LessonError('UNKNOWN', '未找到要重听的卡片')
      if (block.type === 'INTERACTIVE_QUIZ') {
        // 题目音频不预生成，重听时实时讲解
        const chapterText = runtime.subject
          ? `${runtime.subject} ${runtime.chapter}`
          : runtime.chapter
        const quizJson = JSON.stringify({
          title: block.title,
          question: block.content.question,
          options: block.content.options,
          correct_answer: block.content.correct_answer,
          analysis: block.content.analysis,
          attention: block.content.attention,
        })
        const reply = await ask(
          buildQuizReplayMessages(
            chapterText,
            quizJson,
            runtime.answered.has(block.block_id),
            runtime.pace
          )
        )
        await sendLiveAudio(sender, runtime, reply.text, block.block_id)
        return { kind: 'REPLAY', text: reply.text, voice_script: reply.text }
      }
      await sendBlockAudio(sender, runtime, block)
      return {
        kind: 'REPLAY',
        text: `好的，我再讲一遍「${block.title}」。`,
        voice_script: splitVoiceScript(block.voice_script)
          .map((s) => s.text)
          .join('\n'),
      }
    }

    case 'TEXT_SELECTION_ASK': {
      const selectedText = event.payload.selected_text?.trim()
      if (!selectedText) throw new LessonError('UNKNOWN', '没有选中任何内容')
      const chapterText = runtime.subject ? `${runtime.subject} ${runtime.chapter}` : runtime.chapter
      const reply = await ask(
        buildExplainMessages(chapterText, blockContext(block), selectedText)
      )
      await sendReplyAudio(sender, runtime, reply, blockId)
      return { kind: 'EXPLANATION', text: reply.text, voice_script: reply.text }
    }

    case 'CHIP_QUESTION_CLICK': {
      const question = event.payload.chip_question?.trim()
      if (!question) throw new LessonError('UNKNOWN', '没有收到问题内容')
      const chapterText = runtime.subject ? `${runtime.subject} ${runtime.chapter}` : runtime.chapter
      const reply = await ask(
        buildQuestionAnswerMessages(chapterText, blockContext(block), question)
      )
      await sendReplyAudio(sender, runtime, reply, blockId)
      return { kind: 'EXPLANATION', text: reply.text, voice_script: reply.text }
    }

    case 'CHECKPOINT_RETRY': {
      if (!block) throw new LessonError('UNKNOWN', '未找到要重讲的知识点')
      const chapterText = runtime.subject ? `${runtime.subject} ${runtime.chapter}` : runtime.chapter
      const reply = await ask(
        buildCheckpointRetryMessages(chapterText, blockContext(block), runtime.pace)
      )
      await sendReplyAudio(sender, runtime, reply, block.block_id)
      return { kind: 'EXPLANATION', text: reply.text, voice_script: reply.text }
    }

    case 'SIMPLIFY_REPLY': {
      const previousReply = event.payload.target_reply?.trim()
      if (!previousReply) throw new LessonError('UNKNOWN', '没有找到要重新讲解的回复')
      const chapterText = runtime.subject ? `${runtime.subject} ${runtime.chapter}` : runtime.chapter
      const reply = await ask(
        buildSimplerReplyMessages(
          chapterText,
          blockContext(block),
          previousReply,
          runtime.pace,
          artifactContext(runtime)
        )
      )
      await sendReplyAudio(sender, runtime, reply, block?.block_id ?? blockId)
      return { kind: 'EXPLANATION', text: reply.text, voice_script: reply.text }
    }

    case 'PACE_ADJUST': {
      const direction = event.payload.pace_direction === 'FASTER' ? 'FASTER' : 'SLOWER'
      runtime.pace = direction
      const text =
        direction === 'SLOWER'
          ? '好的，我放慢一点，后面会讲得更细一些。'
          : '好的，基础概念我尽量精简，直接讲重点和易错点。'
      sendAudio(sender, runtime, text, null)
      return { kind: 'PACE_ACK', text, voice_script: text }
    }

    case 'FEYNMAN_EXPLAIN': {
      const message = event.payload.user_message?.trim()
      if (!message) throw new LessonError('UNKNOWN', '请输入你的讲解')
      const chapterText = runtime.subject ? `${runtime.subject} ${runtime.chapter}` : runtime.chapter
      const reply = await ask(
        buildFeynmanMessages(chapterText, blockContext(block), message)
      )
      await sendReplyAudio(sender, runtime, reply, block?.block_id ?? blockId)
      return { kind: 'EXPLANATION', text: reply.text, voice_script: reply.text }
    }

    case 'USER_INPUT': {
      const message = event.payload.user_message?.trim()
      if (!message) throw new LessonError('UNKNOWN', '请输入你的问题')
      const chapterText = runtime.subject ? `${runtime.subject} ${runtime.chapter}` : runtime.chapter
      const emitDelta = (delta: string): void => {
        sender.send(
          AgentServerEvent.lessonTextDelta,
          { delta, scope: 'interaction' },
          event.session_id
        )
      }
      const config = await loadChatConfig()
      // 是否出题由模型根据 quiz-authoring 技能自行判断（代码不做意图分支），统一输出 { reply, questions }
      const raw = await completeText(
        config,
        buildUserInputMessages(chapterText, blockContext(block), message, artifactContext(runtime)),
        { signal, onDelta: emitDelta, skills: ['quiz-authoring'] }
      )
      const UserInputSchema = z.object({
        reply: z.string().trim().min(1),
        questions: z.array(InteractiveQuizBlockSchema).optional().default([]),
        new_lesson: z.object({ chapter: z.string().trim().min(1) }).optional(),
      })
      let parsed: z.infer<typeof UserInputSchema>
      try {
        parsed = UserInputSchema.parse(JSON.parse(extractJson(raw)))
      } catch (err) {
        logger.error('Teaching', '答疑内容解析失败', err)
        throw new LessonError('PARSE_ERROR', '答疑内容解析失败，请重试')
      }
      // 同一对话中开始新的章节/产物：复用当前会话新建产物，返回 new_artifact 让前端切换
      if (parsed.new_lesson && parsed.questions.length === 0) {
        const chapter = parsed.new_lesson.chapter.trim()
        const started = await startLesson(chapter, sender, signal, event.session_id)
        return {
          kind: 'EXPLANATION',
          text: parsed.reply,
          voice_script: '',
          new_artifact: {
            sessionId: started.sessionId,
            artifactId: started.artifactId,
            chapter,
          },
        }
      }
      // 模型按技能规范创建的题目卡片：写入运行时并追加到当前产物，推送页面进入答题页
      if (parsed.questions.length > 0) {
        const cards: InteractiveQuizBlock[] = parsed.questions.slice(0, 5).map((card, index) => ({
          ...card,
          block_id: `x-${randomUUID().slice(0, 8)}`,
          title: card.title?.trim() ? card.title : `补充练习 ${index + 1}`,
          voice_script: [] as { section: string; text: string }[],
        }))
        for (const card of cards) runtime.blocks.set(card.block_id, card)
        appendBlocksToArtifact(runtime, cards)
        for (const card of cards) {
          sender.send(AgentServerEvent.lessonBlockReady, card, event.session_id)
        }
        const text = `${parsed.reply}\n\n练习题已加入本课练习，去答题页做做看。`
        const reply: Reply = { text: parsed.reply, voice_script: '' }
        await sendReplyAudio(sender, runtime, reply, blockId)
        return {
          kind: 'EXPLANATION',
          text,
          voice_script: '',
          practice_block_ids: cards.map((card) => card.block_id),
        }
      }
      const reply: Reply = { text: parsed.reply, voice_script: '' }
      const text = `${reply.text}\n\n需要继续当前课程吗？`
      await sendReplyAudio(sender, runtime, reply, blockId)
      return { kind: 'EXPLANATION', text, voice_script: reply.text }
    }

    default:
      throw new LessonError('UNKNOWN', '暂不支持该操作')
  }
}
