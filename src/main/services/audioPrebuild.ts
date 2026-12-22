import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { NarrationSegment } from '@shared/schemas/lesson.schema'
import type { AudioReadyPayload } from '@shared/schemas/ipc'
import { getSettingsDTO } from './settings'
import { logger } from '../logger'

// 课程讲稿预生成的本地 worker 数：与调度器课程通道上限一致
const COURSE_WORKERS = 2
// 朗读文本版本：版本变化后旧缓存自动失效，按新讲稿重新合成
const SPEECH_VERSION = 2

function audioDir(artifactId: string): string {
  return join(app.getPath('userData'), 'audio-cache', artifactId)
}

function segmentFile(artifactId: string, index: number): string {
  return join(audioDir(artifactId), `${index}.mp3`)
}

function segmentMeta(artifactId: string, index: number): string {
  return join(audioDir(artifactId), `${index}.json`)
}

// 读取已预生成的音频，供播放与重听使用；未生成返回 null
export function readPrebuiltAudio(
  artifactId: string,
  index: number
): AudioReadyPayload | null {
  const mp3 = segmentFile(artifactId, index)
  const meta = segmentMeta(artifactId, index)
  if (!existsSync(mp3) || !existsSync(meta)) return null
  try {
    const payload = JSON.parse(readFileSync(meta, 'utf-8')) as AudioReadyPayload & {
      failed?: boolean
      speechVersion?: number
    }
    if (payload.failed || payload.speechVersion !== SPEECH_VERSION) return null
    payload.data_base64 = readFileSync(mp3).toString('base64')
    return payload
  } catch {
    return null
  }
}

// 写入单段预生成音频与元信息，供即时重新合成后复用
function writePrebuiltAudio(artifactId: string, index: number, audio: AudioReadyPayload): void {
  mkdirSync(audioDir(artifactId), { recursive: true })
  writeFileSync(segmentFile(artifactId, index), Buffer.from(audio.data_base64, 'base64'))
  const { data_base64: _data, ...meta } = audio
  writeFileSync(segmentMeta(artifactId, index), JSON.stringify({ ...meta, speechVersion: SPEECH_VERSION }))
}

export function cachePrebuiltAudio(artifactId: string, index: number, audio: AudioReadyPayload): void {
  writePrebuiltAudio(artifactId, index, audio)
}

// 删除产物时清掉该产物的本地音频缓存目录，避免遗留孤儿文件
// 注意：多会话共用同一产物时，只有产物真正被删除才清理（由删除产物流程调用）
export function removeArtifactAudioCache(artifactId: string): void {
  try {
    rmSync(audioDir(artifactId), { recursive: true, force: true })
  } catch (err) {
    logger.warn('Speech', `清理产物 ${artifactId} 音频缓存失败`, err)
  }
}

// 以产物为单位预生成整份逐字稿音频：并发上限 2，全部完成后返回
// onProgress(processed) 每次处理完一段（成功或失败）回调一次，供页面展示合成进度
export async function prebuildNarrationAudio(
  artifactId: string,
  narration: NarrationSegment[],
  synthesize: (text: string, voice: string, rate: number) => Promise<AudioReadyPayload>,
  startIndex = 0,
  onProgress?: (processed: number) => void
): Promise<number> {
  mkdirSync(audioDir(artifactId), { recursive: true })
  const settings = await getSettingsDTO()
  let nextOffset = 0
  let succeeded = 0
  let processed = 0

  const worker = async (): Promise<void> => {
    while (true) {
      const offset = nextOffset++
      if (offset >= narration.length) return
      const index = startIndex + offset
      const segment = narration[offset]
      try {
        // 朗读用补过标题与区块标签的讲稿，页面显示文字不受影响
        const audio = await synthesize(
          segment.speech ?? segment.text,
          settings.ttsVoice,
          settings.speechRate
        )
        writePrebuiltAudio(artifactId, index, audio)
        succeeded++
      } catch (err) {
        // 单段失败不影响整份产物：该段标记为空文件，播放时跳过
        logger.error('Speech', `产物 ${artifactId} 第 ${index} 段语音合成失败`, err)
        writeFileSync(segmentFile(artifactId, index), '')
        writeFileSync(segmentMeta(artifactId, index), JSON.stringify({ failed: true }))
      }
      processed++
      try {
        onProgress?.(processed)
      } catch (err) {
        logger.warn('Speech', '音频预生成进度回调异常', err)
      }
    }
  }

  const workers = Array.from({ length: Math.min(COURSE_WORKERS, narration.length) }, () => worker())
  await Promise.all(workers)
  return succeeded
}
