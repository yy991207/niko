import { memo, type ReactElement } from 'react'
import { useLessonStore } from '../../stores/useLessonStore'
import Markdown from '../Markdown'
import { MessageScrollerItem } from '../ui/message-scroller'
import { Message, MessageContent } from '../ui/message'

// 主对话流式正文：独立订阅 streamingReply，每次增量只重渲染本组件，不带动历史消息列表；
// 流式期间不渲染操作栏/时间/思考过程，结束后由落库消息接管
function StreamingReplyItem(): ReactElement | null {
  const streamingReply = useLessonStore((s) => s.streamingReply)
  if (!streamingReply || !streamingReply.text) return null
  return (
    <MessageScrollerItem>
      <Message>
        <MessageContent className="gap-2">
          <div className="min-w-0 text-sm leading-relaxed text-foreground">
            <Markdown
              text={streamingReply.text}
              streaming
              className="[&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
            />
          </div>
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  )
}

export default memo(StreamingReplyItem)
