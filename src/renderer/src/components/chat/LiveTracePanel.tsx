import { memo, type ReactElement } from 'react'
import { useLessonStore } from '../../stores/useLessonStore'
import { MessageScrollerItem } from '../ui/message-scroller'
import ChatMessage from './ChatMessage'

// 实时回复时间线面板：独立订阅 chatTrace 与 chatThinking，
// 流式正文/思考/工具日志的快照更新只重渲染本组件，不带动消息列表与历史消息
function LiveTracePanel(): ReactElement | null {
  const chatThinking = useLessonStore((s) => s.chatThinking)
  const chatTrace = useLessonStore((s) => s.chatTrace)

  if (!chatThinking) return null
  return (
    <MessageScrollerItem>
      <ChatMessage
        messageId="live-timeline"
        role="assistant"
        text=""
        timeline={chatTrace?.items ?? []}
        traceMs={chatTrace?.durationMs ?? 0}
        traceKey={chatTrace?.traceKey}
        traceRunning={chatTrace ? chatTrace.running : true}
        deferActions
      />
    </MessageScrollerItem>
  )
}

export default memo(LiveTracePanel)
