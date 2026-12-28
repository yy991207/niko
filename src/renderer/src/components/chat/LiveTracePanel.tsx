import { memo, type ReactElement } from 'react'
import { useLessonStore } from '../../stores/useLessonStore'
import ChatTrace from './ChatTrace'
import { MessageScrollerItem } from '../ui/message-scroller'

// 实时思考面板：独立订阅 chatTrace 与 chatThinking，
// 流式思考时每秒多次的快照更新只重渲染本组件，不带动消息列表与历史消息
function LiveTracePanel(): ReactElement | null {
  const chatThinking = useLessonStore((s) => s.chatThinking)
  const chatTrace = useLessonStore((s) => s.chatTrace)

  if (!chatThinking) return null
  return (
    <MessageScrollerItem>
      <ChatTrace
        items={chatTrace?.items ?? []}
        durationMs={chatTrace?.durationMs ?? 0}
        running={chatTrace ? chatTrace.running : true}
        traceKey={chatTrace?.traceKey}
        className="min-w-0 flex-1"
      />
    </MessageScrollerItem>
  )
}

export default memo(LiveTracePanel)
