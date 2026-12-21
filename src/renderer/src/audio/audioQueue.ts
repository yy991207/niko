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

  // 一段播完时回调：返回 true 表示在此暂停等待用户（检查点）
  onSegmentEnd: ((payload: AudioReadyPayload) => boolean) | null = null
  onActive: ((blockId: string | null, section: string | null) => void) | null = null
  onStateChange: ((state: AudioQueueState) => void) | null = null
  onCourseReady: ((ready: boolean) => void) | null = null
  private gapTimer: ReturnType<typeof setTimeout> | null = null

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
      // 临时语音（答疑/重听/提示）：抢占正在播放/暂停的课程音频，或用户暂停住的旧临时音频；
      // 同一批连续到达的临时音频不能被互相打断
      if (this.current) {
        if (this.currentPayload?.source === 'course') {
          this.courseFrozen = true
          this.current.pause()
          this.cleanup()
          this.emitCourseReady()
        } else if (this.paused) {
          this.current.pause()
          this.cleanup()
        }
      }
      if (!this.current) this.paused = false
      this.tempQueue.push(payload)
    }
    this.playNext()
  }

  private playNext(): void {
    if (this.gapTimer) {
      clearTimeout(this.gapTimer)
      this.gapTimer = null
    }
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
      if (this.current !== audio) return
      const finished = this.currentPayload
      this.cleanup()
      // 检查点：讲完一个知识点后停下来，把提问权交给学生
      if (finished && this.onSegmentEnd?.(finished) === true) {
        this.courseFrozen = true
        this.paused = false
        this.emitState()
        this.emitCourseReady()
        return
      }
      // 段间停顿，形成课堂节奏
      const wait = finished?.pause_ms ?? 0
      if (wait > 0) {
        this.gapTimer = setTimeout(() => {
          this.gapTimer = null
          this.playNext()
        }, wait)
        return
      }
      this.playNext()
    }
    audio.onerror = () => {
      if (this.current !== audio) return
      this.cleanup()
      this.playNext()
    }
    this.onActive?.(next.block_id, next.section ?? null)
    this.emitState()
    void audio.play().catch(() => {
      // 已被抢占的旧音频不再影响当前播放
      if (this.current !== audio) return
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
    const audio = this.current
    this.paused = false
    this.emitState()
    void audio.play().catch(() => {
      if (this.current !== audio) return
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

  // 继续上课：若当前在播/暂停的是临时语音则直接掐断，从课程断点继续
  resumeCourse(): void {
    if (this.current && this.currentPayload?.source !== 'course') {
      this.current.pause()
      this.cleanup()
    }
    this.courseFrozen = false
    this.paused = false
    this.emitCourseReady()
    if (this.current) {
      // 课程音频只是被暂停，直接恢复播放
      this.resume()
      return
    }
    this.playNext()
  }

  // 放开课程队列但不打断当前临时语音（费曼挑战点评播完后自动接着上课）
  releaseCourse(): void {
    this.courseFrozen = false
    this.emitCourseReady()
    this.playNext()
  }

  // 开播前冻结课程队列：等倒计时结束或用户点开始再放开
  freezeCourse(): void {
    this.courseFrozen = true
    this.emitCourseReady()
  }

  get canResumeCourse(): boolean {
    return this.courseFrozen && this.courseQueue.length > 0
  }

  // 即时打断：停止当前语音并清空所有队列
  stopAll(): void {
    if (this.gapTimer) {
      clearTimeout(this.gapTimer)
      this.gapTimer = null
    }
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
