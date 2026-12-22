import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { getDb } from '../database'
import { artifacts, chatMessages, learningSessions } from '../database/schema'
import {
  type AudioReadyPayload,
  type LessonErrorCode,
  type LessonErrorPayload,
  type StreamEndPayload,
} from '@shared/schemas/ipc'
import { AgentServerEvent, type StudentProfile } from '@shared/schemas/agent.schema'
import type { AgentSender } from '../agent/sender'
import { LessonBlockSchema, splitVoiceScript, type LessonBlock, type NarrationSegment } from '@shared/schemas/lesson.schema'
import { buildLessonMessages } from '../teaching/prompt'
import { JsonBlockScanner } from '../agent/blockScanner'
import { LessonError, streamChat, type ChatConfig } from '../agent/client'
import { getPlainApiKey, getSettingsDTO } from './settings'
import { synthesizeSpeech } from './speech'
import { prebuildNarrationAudio, readPrebuiltAudio } from './audioPrebuild'
import { buildSpeechText, isNarrationSection, pauseAfterMs } from './speechScript'
import { createRuntime, getRuntime } from './lessonState'
import { clearGenerating, markGenerating } from './sessionActivity'
import { linkArtifactToSession } from './library'
import { requireAccountId } from './auth'
import { logger } from '../logger'

function splitChapter(input: string): { subject: string; chapter: string } {
  const matched = input.trim().match(/^(.*?册)\s*(.+)$/)
  if (matched) {
    return { subject: matched[1].trim(), chapter: matched[2].trim() }
  }
  return { subject: '', chapter: input.trim() }
}

export async function startLesson(
  chapterInput: string,
  sender: AgentSender,
  signal?: AbortSignal,
  existingSessionId?: string,
  // 开课前学情摸底档案（未摸底时为 undefined）
  profile?: StudentProfile | null
): Promise<{ sessionId: string; artifactId: string }> {
  const sessionId = existingSessionId ?? randomUUID()
  const artifactId = randomUUID()
  const { subject, chapter } = splitChapter(chapterInput)
  const now = Date.now()
  const title = chapterInput.trim()
  // 课程产物与会话都归属当前登录账户
  const ownerId = requireAccountId()

  getDb()
    .insert(artifacts)
    .values({
      id: artifactId,
      ownerId,
      sessionId,
      title,
      blocksJson: '[]',
      createdAt: now,
      updatedAt: now,
    })
    .run()
  // 纯聊天会话开课时复用原会话（保留历史消息，更新章节与关联产物）；否则新建会话
  const existing = existingSessionId
    ? getDb()
        .select()
        .from(learningSessions)
        .where(eq(learningSessions.id, existingSessionId))
        .get()
    : undefined
  // 产物与会话建立关联（一个对话可关联多个产物）
  linkArtifactToSession(sessionId, artifactId, now)
  if (existing) {
    // 已有产物的会话继续生成新产物时保留对话标题；纯聊天/摸底会话首次开课才更新标题
    const keepTitle = Boolean(existing.artifactId)
    getDb()
      .update(learningSessions)
      .set({
        ...(keepTitle ? {} : { subject, chapter }),
        status: 'IN_PROGRESS',
        artifactId,
        blocksJson: '[]',
        // 同一会话生成新一节课时重置上一节的答题进度与检查点
        quizStateJson: '',
        quizUiJson: '',
        checkpointBlockId: '',
        updatedAt: now,
      })
      .where(eq(learningSessions.id, sessionId))
      .run()
  } else {
    getDb()
      .insert(learningSessions)
      .values({
        id: sessionId,
        ownerId,
        subject,
        chapter,
        status: 'IN_PROGRESS',
        artifactId,
        blocksJson: '[]',
        createdAt: now,
        updatedAt: now,
      })
      .run()
  }
  // 复用已有会话（纯聊天/摸底会话）开课时，用户消息已由对话入口写入，避免重复
  if (!existing) {
    getDb()
      .insert(chatMessages)
      .values({
        id: randomUUID(),
        sessionId,
        role: 'user',
        kind: 'text',
        content: title,
        artifactId: null,
        createdAt: now,
      })
      .run()
  }

  logger.info('Lesson', '开始生成课程', { sessionId, artifactId, chapter: title })
  createRuntime(sessionId, subject, chapter, artifactId)
  markGenerating(sessionId, artifactId)
  void runLessonGeneration(sessionId, artifactId, title, chapter, sender, signal, profile)
  return { sessionId, artifactId }
}

async function runLessonGeneration(
  sessionId: string,
  artifactId: string,
  title: string,
  chapter: string,
  sender: AgentSender,
  signal?: AbortSignal,
  profile?: StudentProfile | null
): Promise<void> {
  const send = (channel: string, payload: unknown): void => {
    if (!sender.isDestroyed()) {
      sender.send(channel, payload, sessionId)
    }
  }
  const sendError = (
    code: LessonErrorCode,
    message: string,
    extra?: { block_id?: string | null; retry_text?: string }
  ): void => {
    const payload: LessonErrorPayload = { code, message, session_id: sessionId, ...extra }
    send(AgentServerEvent.lessonError, payload)
  }

  try {
    const settings = await getSettingsDTO()
    const apiKey = await getPlainApiKey()
    if (!settings.baseUrl || !settings.modelName || !apiKey) {
      throw new LessonError('NOT_CONFIGURED', '请先在设置中配置大模型接口地址、API Key 与模型名称')
    }
    const config: ChatConfig = {
      baseUrl: settings.baseUrl,
      apiKey,
      model: settings.modelName,
    }
    const runtime = getRuntime(sessionId)
    if (!runtime) {
      throw new LessonError('UNKNOWN', '学习会话初始化失败')
    }

    const blocks: LessonBlock[] = []

    const runAttempt = async (): Promise<void> => {
      const scanner = new JsonBlockScanner()
      await streamChat(
        config,
        buildLessonMessages(
          runtime.subject ? `${runtime.subject} ${chapter}` : chapter,
          profile
        ),
        (delta) => {
          // 原始文本增量同样经 WS 实时输出，供流式展示与后续语音模式使用
          send(AgentServerEvent.lessonTextDelta, { delta, scope: 'lesson' })
          for (const raw of scanner.push(delta)) {
            let block: LessonBlock
            try {
              block = LessonBlockSchema.parse(JSON.parse(raw))
            } catch {
              throw new LessonError('PARSE_ERROR', '模型返回的内容格式不符合教辅卡片规范')
            }
            blocks.push(block)
            runtime.blocks.set(block.block_id, block)
            if (block.type === 'INTERACTIVE_QUIZ') {
              runtime.quizTotal++
            }
            const blocksJson = JSON.stringify(blocks)
            const now = Date.now()
            getDb()
              .update(artifacts)
              .set({ blocksJson, updatedAt: now })
              .where(eq(artifacts.id, artifactId))
              .run()
            getDb()
              .update(learningSessions)
              .set({ blocksJson, updatedAt: now })
              .where(eq(learningSessions.id, sessionId))
              .run()
            send(AgentServerEvent.lessonBlockReady, block)
          }
        },
        // 课程生成强制注入 Pi 技能：教辅体例 + 统一出题规范（同步小测也走题目创建规范）
        { signal, skills: ['textbook-tutor-and-quiz', 'quiz-authoring'] }
      )
      if (blocks.length === 0) {
        throw new LessonError('PARSE_ERROR', '模型没有返回有效的教辅卡片')
      }
    }

    try {
      await runAttempt()
    } catch (err) {
      // 仅在没有产出任何卡片时重试一次，避免界面出现重复卡片
      if (blocks.length === 0 && err instanceof LessonError) {
        await runAttempt()
      } else {
        throw err
      }
    }

    // 生成完成后在会话历史中记录产物消息
    getDb()
      .insert(chatMessages)
      .values({
        id: randomUUID(),
        sessionId,
        role: 'assistant',
        kind: 'artifact',
        content: title,
        artifactId,
        createdAt: Date.now(),
      })
      .run()

    logger.info('Lesson', '课程生成完成', { sessionId, artifactId, blockCount: blocks.length })

    // 文字全部生成完成后，按产物汇总整份逐字稿并预生成音频（并发上限 5）
    const narration: NarrationSegment[] = []
    for (const block of blocks) {
      // 每张卡片的第一段正文前带上卡片标题，念白与衔接语原样朗读
      let titlePending = true
      for (const segment of splitVoiceScript(block.voice_script)) {
        // 小测题目与选项不预生成音频，学生作答后实时讲解；只保留收束语等念白
        if (block.type === 'INTERACTIVE_QUIZ' && !isNarrationSection(segment.section)) continue
        const isFirst = titlePending && !isNarrationSection(segment.section)
        if (isFirst) titlePending = false
        narration.push({
          section: segment.section,
          text: segment.text,
          block_id: block.block_id,
          speech: buildSpeechText(block, segment.section, segment.text, isFirst),
          pause_ms: pauseAfterMs(segment.section),
        })
      }
    }
    const narrationJson = JSON.stringify(narration)
    const now = Date.now()
    getDb().update(artifacts).set({ narrationJson, updatedAt: now }).where(eq(artifacts.id, artifactId)).run()

    const synthesize = async (text: string, voice: string, rate: number) =>
      synthesizeSpeech(text, voice, rate, null, null, 'course')

    const blockTypeById = new Map(blocks.map((block) => [block.block_id, block.type]))
    // 该段结束是否为检查点：知识点/典例/易错点都算“讲”的部分，讲完每张卡片都停下来问学生是否听懂
    const isCheckpointIndex = (index: number): boolean => {
      const segment = narration[index]
      if (!segment) return false
      const type = blockTypeById.get(segment.block_id ?? '')
      if (type !== 'KNOWLEDGE_POINT' && type !== 'EXAMPLE_PROBLEM' && type !== 'PITFALL_ANALYSIS') {
        return false
      }
      // 念白与衔接语本身不作为检查点
      if (isNarrationSection(segment.section)) return false
      const next = narration[index + 1]
      if (!next) return true
      if (next.block_id !== segment.block_id) return true
      return next.section.startsWith('transition')
    }

    const pushSegment = (index: number): void => {
      const segment = narration[index]
      const audio = readPrebuiltAudio(artifactId, index)
      if (audio) {
        const payload: AudioReadyPayload = {
          ...audio,
          block_id: segment.block_id,
          section: segment.section,
          source: 'course',
          index,
          pause_ms: segment.pause_ms,
          checkpoint: isCheckpointIndex(index),
        }
        send(AgentServerEvent.lessonAudioReady, payload)
      }
    }

    // 首批 = 开场念白 + 第一张卡片全部讲稿，先合成先播，缩短首句等待
    const firstBlockEnd = narration.findIndex((n, i) => i > 0 && n.block_id !== narration[0].block_id)
    const firstBatchEnd = firstBlockEnd === -1 ? Math.min(narration.length, 5) : firstBlockEnd
    const firstBatch = narration.slice(0, firstBatchEnd)
    await prebuildNarrationAudio(artifactId, firstBatch, synthesize)
    for (let index = 0; index < firstBatchEnd; index++) pushSegment(index)
    logger.info('Lesson', '课程首批音频已推送', { artifactId, count: firstBatchEnd })

    // 其余段落后台并发预生成，完成后按顺序推送
    const rest = narration.slice(firstBatchEnd)
    if (rest.length > 0) {
      void prebuildNarrationAudio(artifactId, rest, synthesize, firstBatchEnd).then((succeeded) => {
        getDb().update(artifacts).set({ audioReady: 1, updatedAt: Date.now() }).where(eq(artifacts.id, artifactId)).run()
        logger.info('Lesson', '产物音频预生成完成', { artifactId, total: narration.length, succeeded })
        for (let index = firstBatchEnd; index < narration.length; index++) pushSegment(index)
        const endPayload: StreamEndPayload = { session_id: sessionId }
        send(AgentServerEvent.lessonStreamEnd, endPayload)
        clearGenerating(sessionId)
      })
    } else {
      getDb().update(artifacts).set({ audioReady: 1, updatedAt: Date.now() }).where(eq(artifacts.id, artifactId)).run()
      const endPayload: StreamEndPayload = { session_id: sessionId }
      send(AgentServerEvent.lessonStreamEnd, endPayload)
      clearGenerating(sessionId)
    }
  } catch (err) {
    const code: LessonErrorCode = err instanceof LessonError ? err.code : 'UNKNOWN'
    const message = err instanceof Error ? err.message : '课程生成失败，请稍后重试'
    logger.error('Lesson', `课程生成失败（${code}）`, err)
    sendError(code, message)
    clearGenerating(sessionId)
  }
}
