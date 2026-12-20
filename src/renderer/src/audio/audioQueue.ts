import type { AudioReadyPayload } from '@shared/schemas/ipc'
import { base64ToBlob } from '../utils/audio'

export interface AudioQueueState {
  playing: boolean
  paused: boolean
}

// 音频播放队列：课程讲解与答疑临时语音分开排队，答疑可打断课程并在结束后续播
class AudioQueue {
  private courseQueue: AudioReadyPayload[] = []
  private tempQueue: AudioReadyPayload[] = []
  private current: HTMLAudioElement | null = null
  private currentPayload: AudioReadyPayload | null = null
  private currentUrl: string | null = null
  private paused = false
  private expectUserAudio = false
  // 课程是否被答疑打断，冻结后需用户点“继续上课”才恢复
  private courseFrozen = false

  onActive: ((blockId: string | null, section: string | null) => void) | null = null
  onStateChange: ((state: AudioQueueState) => void) | null = null
  onCourseReady: ((ready: boolean) => void) | null = null

  private emitState(): void {
    this.onStateChange?.({ playing: this.current !== null, paused: this.paused })
  }

  private emitCourseReady(): void {
    this.onCourseReady?.(this.courseFrozen && this.courseQueue.length > 0)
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
    if (payload.source === 'course') {
      this.courseQueue.push(payload)
    } else {
      // 临时语音：打断当前课程，冻结课程队列
      if (this.current && this.currentPayload?.source === 'course') {
        this.current.pause()
        this.cleanup()
        this.courseFrozen = true
      }
      this.tempQueue.push(payload)
    }
    this.playNext()
  }

  private playNext(): void {
    if (this.current) return
    const next = this.tempQueue.shift() ?? (!this.courseFrozen ? this.courseQueue.shift() : undefined)
    if (!next) {
      this.paused = false
      this.onActive?.(null, null)
      this.emitState()
      this.emitCourseReady()
      return
    }
    const url = URL.createObjectURL(base64ToBlob(next.data_base64, next.mime_type))
    const audio = new Audio(url)
    audio.playbackRate = this.getPlaybackRate()
    this.current = audio
    this.currentPayload = next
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
    this.currentPayload = null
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
  private playbackRate = 1

  setPlaybackRate(rate: number): void {
    this.playbackRate = rate
    if (this.current) this.current.playbackRate = rate
  }

  getPlaybackRate(): number {
    return this.playbackRate
  }

  // 提问打断：冻结课程队列，停止当前课程音频，但保留剩余内容供续播
  interruptForQuestion(): void {
    if (this.current && this.currentPayload?.source === 'course') {
      this.current.pause()
      this.cleanup()
      this.courseFrozen = true
    } else if (this.courseQueue.length > 0) {
      this.courseFrozen = true
    }
    // 清掉未播的临时语音，避免旧答疑残留
    this.tempQueue = []
    this.emitCourseReady()
  }

  // 继续上课：解冻课程队列并从断点继续
  resumeCourse(): void {
    if (!this.courseFrozen) return
    this.courseFrozen = false
    this.emitCourseReady()
    this.playNext()
  }

  get canResumeCourse(): boolean {
    return this.courseFrozen && this.courseQueue.length > 0
  }

  // 即时打断：停止当前语音并清空所有队列
  stopAll(): void {
    this.courseQueue = []
    this.tempQueue = []
    if (this.current) {
      this.current.pause()
      this.cleanup()
    }
    this.paused = false
    this.courseFrozen = false
    this.onActive?.(null, null)
    this.emitState()
    this.emitCourseReady()
  }
}

export const audioQueue = new AudioQueue()
