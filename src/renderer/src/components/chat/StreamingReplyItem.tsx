import { memo, type ReactElement } from 'react'
import { useLessonStore } from '../../stores/useLessonStore'
import { MessageScrollerItem } from '../ui/message-scroller'
import ChatMessage from './ChatMessage'

// 主对话流式正文：独立订阅 streamingReply，每次增量只重渲染本组件，不带动历史消息列表；
// 渲染直接复用主对话/旁路问答同一个 ChatMessage（Markdown 走静态 Streamdown，不用流式专用 props，
// 避免流式模式重解析产生重复片段）；deferActions 让流式期间不显示操作栏，结束后由落库消息接管
function StreamingReplyItem(): ReactElement | null {
  const streamingReply = useLessonStore((s) => s.streamingReply)
  if (!streamingReply || !streamingReply.text) return null
  return (
    <MessageScrollerItem>
      <ChatMessage
        messageId="streaming-reply"
        role="assistant"
        text={streamingReply.text}
        deferActions
      />
    </MessageScrollerItem>
  )
}

export default memo(StreamingReplyItem)
