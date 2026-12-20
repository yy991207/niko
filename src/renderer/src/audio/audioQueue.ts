import type { AudioReadyPayload } from '@shared/schemas/ipc'
import { base64ToBlob } from '../utils/audio'

export interface AudioQueueState {
  playing: boolean
  paused: boolean
}

// 音频播放队列：按顺序播放主进程推送的语音，并在播放时通知当前卡片
class AudioQueue {
  private queue: AudioReadyPayload[] = []
  private current: HTMLAudioElement | null = null
  private currentUrl: string | null = null
  private paused = false
  private expectUserAudio = false
  private playbackRate = 1

  onActive: ((blockId: string | null, section: string | null) => void) | null = null
  onStateChange: ((state: AudioQueueState) => void) | null = null

  private emitState(): void {
    this.onStateChange?.({ playing: this.current !== null, paused: this.paused })
  }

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
      this.paused = false
      // 队列播完，清掉上一区块的高亮，避免讲解结束后仍停留在旧区块
      this.onActive?.(null, null)
      this.emitState()
      return
    }
    const url = URL.createObjectURL(base64ToBlob(next.data_base64, next.mime_type))
    const audio = new Audio(url)
    audio.playbackRate = this.playbackRate
    this.current = audio
    this.currentUrl = url
    this.paused = false
    audio.onended = () => {
      this.cleanup()
      this.playNext()
    }
    audio.onerror = () => {
      this.cleanup()
      this.playNext()
    }
    this.onActive?.(next.block_id, next.section ?? null)
    this.emitState()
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

  // 暂停当前语音（保留队列，可继续播放）
  pause(): void {
    if (!this.current || this.paused) return
    this.current.pause()
    this.paused = true
    this.emitState()
  }

  // 继续播放被暂停的语音
  resume(): void {
    if (!this.current || !this.paused) return
    this.paused = false
    this.emitState()
    void this.current.play().catch(() => {
      this.cleanup()
      this.playNext()
    })
  }

  togglePause(): void {
    if (this.paused) {
      this.resume()
    } else {
      this.pause()
    }
  }

  // 播放倍速：对当前与后续音频生效，不影响已生成的音频内容
  setPlaybackRate(rate: number): void {
    this.playbackRate = rate
    if (this.current) this.current.playbackRate = rate
  }

  getPlaybackRate(): number {
    return this.playbackRate
  }

  // 即时打断：停止当前语音并清空未播放队列
  stopAll(): void {
    this.queue = []
    if (this.current) {
      this.current.pause()
      this.cleanup()
    }
    this.paused = false
    // 打断播放时同样清掉高亮
    this.onActive?.(null, null)
    this.emitState()
  }

  get isPlaying(): boolean {
    return this.current !== null
  }
}

export const audioQueue = new AudioQueue()
