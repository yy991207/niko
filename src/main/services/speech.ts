import { EdgeTTS } from 'node-edge-tts'
import { app } from 'electron'
import { mkdirSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AudioReadyPayload } from '@shared/schemas/ipc'
import { LOCAL_TTS_VOICE } from '@shared/schemas/settings.schema'
import { logger } from '../logger'
import { synthesizeLocalSpeech } from './localSpeech'
import { runWithTtsLimit } from './ttsLimiter'

const TTS_TIMEOUT_MS = 20000

// 语速倍率（0.8~1.5）转换为 Edge TTS 的百分比增量格式
export function rateToPercent(rate: number): string {
  const percent = Math.round((rate - 1) * 100)
  return percent >= 0 ? `+${percent}%` : `${percent}%`
}

// 在线音色偶发 429 限流：退避重试，最多 3 次
const TTS_MAX_ATTEMPTS = 3
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function synthesizeSpeech(
  text: string,
  voice: string,
  rate: number,
  blockId: string | null,
  section: string | null = null,
  channel: 'course' | 'temp' = 'temp'
): Promise<AudioReadyPayload> {
  // 本地音色走 Windows 自带朗读引擎，离线生成、不会限流，但仍纳入并发统计
  if (voice === LOCAL_TTS_VOICE) {
    const local = await runWithTtsLimit(channel, () => synthesizeLocalSpeech(text, rate, blockId, section))
    return { ...local, source: channel }
  }

  const cacheDir = join(app.getPath('userData'), 'audio-cache')
  mkdirSync(cacheDir, { recursive: true })
  const audioId = randomUUID()
  const filePath = join(cacheDir, `${audioId}.mp3`)

  const tts = new EdgeTTS({
    voice,
    rate: rateToPercent(rate),
    pitch: '+0Hz',
    volume: '+0%',
    saveSubtitles: false,
    timeout: TTS_TIMEOUT_MS,
  })

  try {
    return await runWithTtsLimit(channel, async () => {
    for (let attempt = 1; attempt <= TTS_MAX_ATTEMPTS; attempt++) {
      try {
        await tts.ttsPromise(text, filePath)
        const buffer = await readFile(filePath)
        return {
          audio_id: audioId,
          block_id: blockId,
          section,
          mime_type: 'audio/mpeg',
          data_base64: buffer.toString('base64'),
          rate,
          source: channel,
        }
      } catch (err) {
        const limited = err instanceof Error && err.message.includes('429')
        if (!limited || attempt === TTS_MAX_ATTEMPTS) throw err
        logger.warn('Speech', `语音合成被限流，第 ${attempt} 次重试`, err.message)
        await sleep(1000 * 2 ** (attempt - 1))
      }
    }
    throw new Error('语音合成失败')
    })
  } finally {
    rmSync(filePath, { force: true })
  }
}

export async function testTts(
  voice: string,
  rate: number
): Promise<{ ok: boolean; message: string; audio: AudioReadyPayload | null }> {
  try {
    const audio = await synthesizeSpeech(
      '你好，我是你的 AI 老师，这是语音试听。',
      voice,
      rate,
      null
    )
    return { ok: true, message: '语音合成成功，正在播放试听', audio }
  } catch (err) {
    logger.error('Speech', '试听语音合成失败', err)
    return { ok: false, message: '语音合成失败，请检查网络连接后重试', audio: null }
  }
}
