import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import { eq } from 'drizzle-orm'
import { getDb } from '../database'
import { artifacts, chatMessages, learningSessions } from '../database/schema'
import {
  IpcEvent,
  type LessonErrorCode,
  type LessonErrorPayload,
  type StreamEndPayload,
} from '@shared/schemas/ipc'
import { LessonBlockSchema, splitVoiceScript, type LessonBlock } from '@shared/schemas/lesson.schema'
import { buildLessonMessages } from '../teaching/prompt'
import { JsonBlockScanner } from '../agent/blockScanner'
import { LessonError, streamChat, type ChatConfig } from '../agent/client'
import { getPlainApiKey, getSettingsDTO } from './settings'
import { synthesizeSpeech } from './speech'
import { createRuntime, getRuntime } from './lessonState'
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
  sender: WebContents
): Promise<{ sessionId: string; artifactId: string }> {
  const sessionId = randomUUID()
  const artifactId = randomUUID()
  const { subject, chapter } = splitChapter(chapterInput)
  const now = Date.now()
  const title = chapterInput.trim()

  getDb()
    .insert(artifacts)
    .values({
      id: artifactId,
      sessionId,
      title,
      blocksJson: '[]',
      createdAt: now,
      updatedAt: now,
    })
    .run()
  getDb()
    .insert(learningSessions)
    .values({
      id: sessionId,
      subject,
      chapter,
      status: 'IN_PROGRESS',
      artifactId,
      blocksJson: '[]',
      createdAt: now,
      updatedAt: now,
    })
    .run()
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

  logger.info('Lesson', '开始生成课程', { sessionId, artifactId, chapter: title })
  createRuntime(sessionId, subject, chapter, artifactId)
  void runLessonGeneration(sessionId, artifactId, title, chapter, sender)
  return { sessionId, artifactId }
}

async function runLessonGeneration(
  sessionId: string,
  artifactId: string,
  title: string,
  chapter: string,
  sender: WebContents
): Promise<void> {
  const send = (channel: string, payload: unknown): void => {
    if (!sender.isDestroyed()) {
      sender.send(channel, payload)
    }
  }
  const sendError = (
    code: LessonErrorCode,
    message: string,
    extra?: { block_id?: string | null; retry_text?: string }
  ): void => {
    const payload: LessonErrorPayload = { code, message, session_id: sessionId, ...extra }
    send(IpcEvent.lessonError, payload)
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
    let audioChain: Promise<void> = Promise.resolve()

    const enqueueAudio = (block: LessonBlock): void => {
      const segments = splitVoiceScript(block.voice_script)
      for (const segment of segments) {
        audioChain = audioChain.then(async () => {
          try {
            const audio = await synthesizeSpeech(
              segment.text,
              settings.ttsVoice,
              settings.speechRate,
              block.block_id,
              segment.section || null
            )
            send(IpcEvent.lessonAudioReady, audio)
          } catch (err) {
            logger.error('Speech', '卡片语音合成失败', err)
            sendError('TTS_FAILED', '这张卡片的语音暂时没合成出来，不影响看文字，点「重试语音」再试一次', {
              block_id: block.block_id,
            })
          }
        })
      }
    }

    const runAttempt = async (): Promise<void> => {
      const scanner = new JsonBlockScanner()
      await streamChat(
        config,
        buildLessonMessages(runtime.subject ? `${runtime.subject} ${chapter}` : chapter),
        (delta) => {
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
            send(IpcEvent.lessonBlockReady, block)
            enqueueAudio(block)
          }
        }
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
    await audioChain
    const endPayload: StreamEndPayload = { session_id: sessionId }
    send(IpcEvent.lessonStreamEnd, endPayload)
  } catch (err) {
    const code: LessonErrorCode = err instanceof LessonError ? err.code : 'UNKNOWN'
    const message = err instanceof Error ? err.message : '课程生成失败，请稍后重试'
    logger.error('Lesson', `课程生成失败（${code}）`, err)
    sendError(code, message)
  }
}
