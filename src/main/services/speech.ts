import { EdgeTTS } from 'node-edge-tts'
import { app } from 'electron'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { AudioReadyPayload } from '@shared/schemas/ipc'
import { logger } from '../logger'

const TTS_TIMEOUT_MS = 20000

// 语速倍率（0.8~1.5）转换为 Edge TTS 的百分比增量格式
export function rateToPercent(rate: number): string {
  const percent = Math.round((rate - 1) * 100)
  return percent >= 0 ? `+${percent}%` : `${percent}%`
}

export async function synthesizeSpeech(
  text: string,
  voice: string,
  rate: number,
  blockId: string | null,
  section: string | null = null
): Promise<AudioReadyPayload> {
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
    await tts.ttsPromise(text, filePath)
    const buffer = readFileSync(filePath)
    return {
      audio_id: audioId,
      block_id: blockId,
      section,
      mime_type: 'audio/mpeg',
      data_base64: buffer.toString('base64'),
      rate,
    }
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
