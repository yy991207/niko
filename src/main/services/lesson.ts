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
import {
  CourseOutlineBlockSchema,
  LessonBlockSchema,
  splitVoiceScript,
  type CourseOutlineBlock,
  type LessonBlock,
  type NarrationSegment,
  type OutlineItem,
  type OutlineItemKind,
} from '@shared/schemas/lesson.schema'
import { buildModuleMessages, buildOutlineMessages, MODULE_LABEL } from '../teaching/prompt'
import { JsonBlockScanner } from '../agent/blockScanner'
import { LessonError, extractJson, streamChat, type ChatConfig } from '../agent/client'
import { loadChatConfig } from './teaching'
import { synthesizeSpeech } from './speech'
import { prebuildNarrationAudio, readPrebuiltAudio } from './audioPrebuild'
import { buildSpeechText, isNarrationSection, pauseAfterMs } from './speechScript'
import { createRuntime, getRuntime } from './lessonState'
import { clearGenerating, markGenerating } from './sessionActivity'
import { artifactPathFor, linkArtifactToSession } from './library'
import { requireAccountId } from './auth'
import { logger } from '../logger'
import { emitSkills, type TraceRecorder } from './trace'

function splitChapter(input: string): { subject: string; chapter: string } {
  const matched = input.trim().match(/^(.*?册)\s*(.+)$/)
  if (matched) {
    return { subject: matched[1].trim(), chapter: matched[2].trim() }
  }
  return { subject: '', chapter: input.trim() }
}

// 课程目录的模块顺序与 block_id 前缀（与 prompt.ts 的两阶段生成协议一致）
const MODULE_ORDER: OutlineItemKind[] = [
  'KNOWLEDGE_POINT',
  'EXAMPLE_PROBLEM',
  'PITFALL_ANALYSIS',
  'INTERACTIVE_QUIZ',
]
const MODULE_PREFIX: Record<OutlineItemKind, string> = {
  KNOWLEDGE_POINT: 'k',
  EXAMPLE_PROBLEM: 'e',
  PITFALL_ANALYSIS: 'p',
  INTERACTIVE_QUIZ: 'q',
}

function isFatalLessonError(err: unknown): boolean {
  return (
    err instanceof LessonError &&
    (err.code === 'INTERRUPTED' ||
      err.code === 'NOT_CONFIGURED' ||
      err.code === 'INVALID_API_KEY' ||
      err.code === 'INSUFFICIENT_BALANCE')
  )
}

function inferKindFromBlockId(blockId: string): OutlineItemKind | null {
  if (/^k\d+$/.test(blockId)) return 'KNOWLEDGE_POINT'
  if (/^e\d+$/.test(blockId)) return 'EXAMPLE_PROBLEM'
  if (/^p\d+$/.test(blockId)) return 'PITFALL_ANALYSIS'
  if (/^q\d+$/.test(blockId)) return 'INTERACTIVE_QUIZ'
  return null
}

// 把模型输出的课程目录归一化为可用的 COURSE_OUTLINE 卡片：
// 补齐/去重 block_id、过滤无效条目、按四大模块稳定排序、统一 id 与 voice_script。
function normalizeOutline(raw: string, chapter: string): CourseOutlineBlock {
  let data: unknown
  try {
    data = JSON.parse(extractJson(raw))
  } catch {
    throw new LessonError('PARSE_ERROR', '模型返回的课程目录格式不正确')
  }
  const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  const contentObj = (
    obj.content && typeof obj.content === 'object' ? obj.content : {}
  ) as Record<string, unknown>
  const rawItems = Array.isArray(contentObj.items) ? contentObj.items : []

  const counters: Record<OutlineItemKind, number> = {
    KNOWLEDGE_POINT: 0,
    EXAMPLE_PROBLEM: 0,
    PITFALL_ANALYSIS: 0,
    INTERACTIVE_QUIZ: 0,
  }
  const used = new Set<string>(['outline'])
  const items: OutlineItem[] = []
  for (const rawItem of rawItems) {
    if (!rawItem || typeof rawItem !== 'object') continue
    const it = rawItem as Record<string, unknown>
    const title = typeof it.title === 'string' ? it.title.trim() : ''
    if (!title) continue
    let kind: OutlineItemKind | null = MODULE_ORDER.includes(it.kind as OutlineItemKind)
      ? (it.kind as OutlineItemKind)
      : null
    let blockId = typeof it.block_id === 'string' ? it.block_id.trim() : ''
    if (!kind && blockId) kind = inferKindFromBlockId(blockId)
    if (!kind) continue
    const matched = /^([kepq])(\d+)$/.exec(blockId)
    if (matched && matched[1] === MODULE_PREFIX[kind]) {
      counters[kind] = Math.max(counters[kind], Number(matched[2]))
    } else {
      // 不符合 k1/e1/p1/q1 规范的标识统一重新编号，保证与后续生成协议一致
      blockId = ''
    }
    if (!blockId || used.has(blockId)) {
      counters[kind] += 1
      blockId = `${MODULE_PREFIX[kind]}${counters[kind]}`
      while (used.has(blockId)) {
        counters[kind] += 1
        blockId = `${MODULE_PREFIX[kind]}${counters[kind]}`
      }
    }
    used.add(blockId)
    items.push({
      id: `o${items.length + 1}`,
      kind,
      block_id: blockId,
      title,
      summary: typeof it.summary === 'string' ? it.summary.trim() : '',
    })
  }
  if (items.length === 0) {
    throw new LessonError('PARSE_ERROR', '模型没有返回有效的课程目录')
  }
  items.sort((a, b) => MODULE_ORDER.indexOf(a.kind) - MODULE_ORDER.indexOf(b.kind))

  const objectivesRaw = Array.isArray(contentObj.objectives) ? contentObj.objectives : []
  const objectives = objectivesRaw
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim())
    .slice(0, 6)

  const outline: CourseOutlineBlock = {
    block_id: 'outline',
    type: 'COURSE_OUTLINE',
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : `${chapter} 同步精讲`,
    content: {
      intro: typeof contentObj.intro === 'string' ? contentObj.intro.trim() : '',
      objectives,
      items,
    },
    voice_script: [],
  }
  try {
    return CourseOutlineBlockSchema.parse(outline)
  } catch {
    throw new LessonError('PARSE_ERROR', '模型返回的课程目录格式不正确')
  }
}

export async function startLesson(
  chapterInput: string,
  sender: AgentSender,
  signal?: AbortSignal,
  existingSessionId?: string,
  // 开课前学情摸底档案（未摸底时为 undefined）
  profile?: StudentProfile | null,
  // 本轮 AI 回复的思考过程记录（对话入口开课时传入，生成结束由本流程收尾）
  trace?: TraceRecorder
): Promise<{ sessionId: string; artifactId: string }> {
  const sessionId = existingSessionId ?? randomUUID()
  const artifactId = randomUUID()
  const { subject, chapter } = splitChapter(chapterInput)
  const now = Date.now()
  const title = chapterInput.trim()
  // 课程产物与会话都归属当前登录账户
  const ownerId = requireAccountId()

  // 讲义产物：内容存 blocks_json / narration_json，虚拟路径固定为 artifacts/<id>/lesson.json
  const artifactPath = artifactPathFor(artifactId, 'lesson', 'lesson', title)
  getDb()
    .insert(artifacts)
    .values({
      id: artifactId,
      ownerId,
      sessionId,
      title,
      kind: 'lesson',
      format: 'lesson',
      path: artifactPath,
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
        artifactPath,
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
        artifactPath,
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
  void runLessonGeneration(sessionId, artifactId, title, chapter, sender, signal, profile, trace)
  return { sessionId, artifactId }
}

async function runLessonGeneration(
  sessionId: string,
  artifactId: string,
  title: string,
  chapter: string,
  sender: AgentSender,
  signal?: AbortSignal,
  profile?: StudentProfile | null,
  trace?: TraceRecorder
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
    const config: ChatConfig = await loadChatConfig()
    const runtime = getRuntime(sessionId)
    if (!runtime) {
      throw new LessonError('UNKNOWN', '学习会话初始化失败')
    }

    const blocks: LessonBlock[] = []
    const chapterPrompt = runtime.subject ? `${runtime.subject} ${chapter}` : chapter

    const pushBlock = (block: LessonBlock): void => {
      if (blocks.some((existing) => existing.block_id === block.block_id)) return
      blocks.push(block)
      runtime.blocks.set(block.block_id, block)
      if (block.type === 'INTERACTIVE_QUIZ') {
        runtime.quizTotal++
      }
      const blocksJson = JSON.stringify(blocks)
      const now = Date.now()
      // 卡片只写产物表，会话仅保留产物 id，按 id 读取最新卡片
      getDb()
        .update(artifacts)
        .set({ blocksJson, updatedAt: now })
        .where(eq(artifacts.id, artifactId))
        .run()
      getDb()
        .update(learningSessions)
        .set({ updatedAt: now })
        .where(eq(learningSessions.id, sessionId))
        .run()
      send(AgentServerEvent.lessonBlockReady, block)
    }

    // ===== 第一步：先生成系统课程目录（后续正文严格按目录逐条展开） =====
    const generateOutline = async (): Promise<CourseOutlineBlock> => {
      const raw = await streamChat(
        config,
        buildOutlineMessages(chapterPrompt, profile),
        () => undefined,
        {
          signal,
          skills: ['textbook-tutor-and-quiz', 'quiz-authoring'],
          onThinking: (delta) => trace?.thinking(delta),
        }
      )
      return normalizeOutline(raw, chapter)
    }
    // 规划课程目录：用进度项展示（0/1 → 1/1），并记录本次调用注入的技能
    trace?.progress('规划课程目录', 0, 1)
    emitSkills(trace, ['textbook-tutor-and-quiz', 'quiz-authoring'])
    let outline: CourseOutlineBlock | null = null
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        outline = await generateOutline()
        break
      } catch (err) {
        if (attempt === 1 || isFatalLessonError(err)) throw err
        logger.warn('Lesson', '课程目录生成失败，重试一次', err)
      }
    }
    if (!outline) {
      throw new LessonError('PARSE_ERROR', '模型没有返回有效的课程目录')
    }
    const courseOutline: CourseOutlineBlock = outline
    pushBlock(courseOutline)
    trace?.progress('规划课程目录', 1, 1)
    logger.info('Lesson', '课程目录已生成', {
      sessionId,
      itemCount: courseOutline.content.items.length,
    })

    // ===== 第二步：按目录的四大模块逐个生成正文卡片（每张卡片与目录条目一一对应） =====
    // 产物生成总进度：已产出正文卡片 / 课程目录条目总数（挂在“同步教辅内容生成”技能上展示）
    const totalCards = courseOutline.content.items.length
    let producedCards = 0
    trace?.skillProgress('textbook-tutor-and-quiz', 0, totalCards)
    for (const kind of MODULE_ORDER) {
      const items = courseOutline.content.items.filter((item) => item.kind === kind)
      if (items.length === 0) continue
      const moduleText = `生成「${MODULE_LABEL[kind]}」模块`
      trace?.progress(moduleText, 0, items.length)
      emitSkills(trace, ['textbook-tutor-and-quiz', 'quiz-authoring'])
      const runModule = async (): Promise<number> => {
        let produced = 0
        const scanner = new JsonBlockScanner()
        await streamChat(
          config,
          buildModuleMessages({ chapter: chapterPrompt, outline: courseOutline, kind, items, profile }),
          (delta) => {
            // 原始文本增量同样经 WS 实时输出，供流式展示与后续语音模式使用
            send(AgentServerEvent.lessonTextDelta, { delta, scope: 'lesson' })
            for (const raw of scanner.push(delta)) {
              const expected = items[produced]
              let parsedRaw: unknown
              try {
                parsedRaw = JSON.parse(raw)
              } catch {
                throw new LessonError('PARSE_ERROR', '模型返回的内容格式不符合教辅卡片规范')
              }
              // block_id / type / title 以课程目录为准，保证左侧目录能准确对应与跳转
              const candidate =
                parsedRaw && typeof parsedRaw === 'object'
                  ? {
                      ...(parsedRaw as Record<string, unknown>),
                      type: kind,
                      block_id: expected?.block_id ?? `${MODULE_PREFIX[kind]}${produced + 1}`,
                      ...(expected ? { title: expected.title } : {}),
                    }
                  : parsedRaw
              let block: LessonBlock
              try {
                block = LessonBlockSchema.parse(candidate)
              } catch {
                throw new LessonError('PARSE_ERROR', '模型返回的内容格式不符合教辅卡片规范')
              }
              produced += 1
              pushBlock(block)
              // 卡片产出即推进模块进度与产物总进度（页面折叠状态下也能看到进度条前进）
              trace?.progress(moduleText, produced, items.length)
              producedCards += 1
              trace?.skillProgress('textbook-tutor-and-quiz', producedCards, totalCards)
            }
          },
          // 课程生成强制注入 Pi 技能：教辅体例 + 统一出题规范（同步小测也走题目创建规范）
          {
            signal,
            skills: ['textbook-tutor-and-quiz', 'quiz-authoring'],
            onThinking: (delta) => trace?.thinking(delta),
          }
        )
        return produced
      }

      let produced = 0
      for (let attempt = 0; attempt < 2; attempt++) {
        const before = blocks.length
        try {
          produced = await runModule()
          if (produced > 0) break
          if (attempt === 1) {
            throw new LessonError('PARSE_ERROR', `「${MODULE_LABEL[kind]}」模块没有生成有效卡片`)
          }
        } catch (err) {
          // 仅在本模块尚未产出任何卡片时重试一次，避免界面出现重复卡片
          if (attempt === 1 || blocks.length > before || isFatalLessonError(err)) throw err
          logger.warn('Lesson', `「${MODULE_LABEL[kind]}」模块生成失败，重试一次`, err)
        }
      }
      if (produced === 0) {
        throw new LessonError('PARSE_ERROR', `「${MODULE_LABEL[kind]}」模块没有生成有效卡片`)
      }
      if (produced < items.length) {
        logger.warn('Lesson', '模块实际生成卡片少于目录条目', {
          kind,
          produced,
          expected: items.length,
        })
      }
      logger.info('Lesson', `模块生成完成：${MODULE_LABEL[kind]}`, { kind, produced })
    }

    // 生成完成后在会话历史中记录产物消息（带产物虚拟路径，点击卡片按路径打开）
    getDb()
      .insert(chatMessages)
      .values({
        id: randomUUID(),
        sessionId,
        role: 'assistant',
        kind: 'artifact',
        content: title,
        artifactId,
        artifactPath: artifactPathFor(artifactId, 'lesson', 'lesson', title),
        createdAt: Date.now(),
      })
      .run()

    logger.info('Lesson', '课程生成完成', { sessionId, artifactId, blockCount: blocks.length })

    // 文字全部生成完成后，按产物汇总整份逐字稿并预生成音频（并发上限 2）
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

    // 讲解音频预生成进度：已处理段数 / 讲稿总段数（首批先合成先播，其余后台并发补齐）
    const audioProgressText = '预生成讲解音频'
    trace?.progress(audioProgressText, 0, narration.length)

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
    await prebuildNarrationAudio(artifactId, firstBatch, synthesize, 0, (processed) =>
      trace?.progress(audioProgressText, Math.min(processed, firstBatchEnd), narration.length)
    )
    for (let index = 0; index < firstBatchEnd; index++) pushSegment(index)
    trace?.progress(audioProgressText, firstBatchEnd, narration.length)
    logger.info('Lesson', '课程首批音频已推送', { artifactId, count: firstBatchEnd })

    // 其余段落后台并发预生成，完成后按顺序推送
    const rest = narration.slice(firstBatchEnd)
    if (rest.length > 0) {
      void prebuildNarrationAudio(artifactId, rest, synthesize, firstBatchEnd, (processed) =>
        trace?.progress(
          audioProgressText,
          Math.min(firstBatchEnd + processed, narration.length),
          narration.length
        )
      ).then((succeeded) => {
        getDb().update(artifacts).set({ audioReady: 1, updatedAt: Date.now() }).where(eq(artifacts.id, artifactId)).run()
        logger.info('Lesson', '产物音频预生成完成', { artifactId, total: narration.length, succeeded })
        for (let index = firstBatchEnd; index < narration.length; index++) pushSegment(index)
        const endPayload: StreamEndPayload = { session_id: sessionId }
        trace?.progress(audioProgressText, narration.length, narration.length)
        trace?.finish()
        send(AgentServerEvent.lessonStreamEnd, endPayload)
        clearGenerating(sessionId)
      })
    } else {
      getDb().update(artifacts).set({ audioReady: 1, updatedAt: Date.now() }).where(eq(artifacts.id, artifactId)).run()
      const endPayload: StreamEndPayload = { session_id: sessionId }
      trace?.progress(audioProgressText, narration.length, narration.length)
      trace?.finish()
      send(AgentServerEvent.lessonStreamEnd, endPayload)
      clearGenerating(sessionId)
    }
  } catch (err) {
    const code: LessonErrorCode = err instanceof LessonError ? err.code : 'UNKNOWN'
    const message = err instanceof Error ? err.message : '课程生成失败，请稍后重试'
    logger.error('Lesson', `课程生成失败（${code}）`, err)
    trace?.finish()
    sendError(code, message)
    clearGenerating(sessionId)
  }
}
