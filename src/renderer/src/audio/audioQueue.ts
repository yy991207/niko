import type { AudioReadyPayload } from '@shared/schemas/ipc'
import { base64ToBlob } from '../utils/audio'

// 主对话回复语音朗读：同一时间只播放一条，新的朗读会抢占旧的
class AudioQueue {
  private current: HTMLAudioElement | null = null
  private currentUrl: string | null = null
  // 当前播放中的消息及播完回调
  private currentChat: { messageId: string; onEnd?: () => void } | null = null
  private pendingChat: {
    messageId: string
    payload: AudioReadyPayload
    onStart?: () => void
    onEnd?: () => void
  } | null = null

  private cleanup(): void {
    if (this.currentChat) {
      const chat = this.currentChat
      this.currentChat = null
      chat.onEnd?.()
    }
    if (this.currentUrl) {
      URL.revokeObjectURL(this.currentUrl)
    }
    this.current = null
    this.currentUrl = null
  }

  // 独占播放单条对话回复语音，抢占正在播放的旧语音
  playChatReply(
    messageId: string,
    payload: AudioReadyPayload,
    callbacks?: { onStart?: () => void; onEnd?: () => void }
  ): void {
    this.pendingChat = null
    if (this.current) {
      this.current.pause()
      this.cleanup()
    }
    this.pendingChat = {
      messageId,
      payload,
      onStart: callbacks?.onStart,
      onEnd: callbacks?.onEnd,
    }
    this.playNext()
  }

  private playNext(): void {
    const chat = this.pendingChat
    if (!chat) return
    this.pendingChat = null
    const url = URL.createObjectURL(base64ToBlob(chat.payload.data_base64, chat.payload.mime_type))
    const audio = new Audio(url)
    this.current = audio
    this.currentUrl = url
    this.currentChat = { messageId: chat.messageId, onEnd: chat.onEnd }
    chat.onStart?.()
    audio.onended = () => {
      if (this.current !== audio) return
      this.cleanup()
    }
    audio.onerror = () => {
      if (this.current !== audio) return
      this.cleanup()
    }
    void audio.play().catch(() => {
      if (this.current !== audio) return
      this.cleanup()
    })
  }

  // 停止正在播放/待播的对话朗读语音
  stopChatReply(): void {
    this.pendingChat = null
    if (this.current) {
      this.current.pause()
      this.cleanup()
    }
  }
}

export const audioQueue = new AudioQueue()
