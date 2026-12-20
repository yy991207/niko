import type { AudioReadyPayload } from '@shared/schemas/ipc'
import { base64ToBlob } from '../utils/audio'

// 音频播放队列：按顺序播放主进程推送的语音，并在播放时通知当前卡片
class AudioQueue {
  private queue: AudioReadyPayload[] = []
  private current: HTMLAudioElement | null = null
  private currentUrl: string | null = null
  private expectUserAudio = false

  onActiveBlock: ((blockId: string | null) => void) | null = null
  onPlayingChange: ((playing: boolean) => void) | null = null

  // 用户主动触发（重听/提问/提示等）时，即使关闭自动朗读也要播放这次语音
  markUserAudio(): void {
    this.expectUserAudio = true
  }

  takeUserAudio(): boolean {
    const value = this.expectUserAudio
    this.expectUserAudio = false
    return value
  }

  enqueue(payload: AudioReadyPayload): void {
    this.queue.push(payload)
    this.playNext()
  }

  private playNext(): void {
    if (this.current) return
    const next = this.queue.shift()
    if (!next) {
      this.onPlayingChange?.(false)
      return
    }
    const url = URL.createObjectURL(base64ToBlob(next.data_base64, next.mime_type))
    const audio = new Audio(url)
    this.current = audio
    this.currentUrl = url
    audio.onended = () => {
      this.cleanup()
      this.playNext()
    }
    audio.onerror = () => {
      this.cleanup()
      this.playNext()
    }
    this.onActiveBlock?.(next.block_id)
    this.onPlayingChange?.(true)
    void audio.play().catch(() => {
      this.cleanup()
      this.playNext()
    })
  }

  private cleanup(): void {
    if (this.currentUrl) {
      URL.revokeObjectURL(this.currentUrl)
    }
    this.current = null
    this.currentUrl = null
  }

  // 即时打断：停止当前语音并清空未播放队列
  stopAll(): void {
    this.queue = []
    if (this.current) {
      this.current.pause()
      this.cleanup()
    }
    this.onPlayingChange?.(false)
  }

  get isPlaying(): boolean {
    return this.current !== null
  }
}

export const audioQueue = new AudioQueue()
