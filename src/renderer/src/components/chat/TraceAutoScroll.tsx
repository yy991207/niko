import { memo, type ReactElement } from 'react'
import { useLessonStore } from '../../stores/useLessonStore'
import ChatAutoScroll from './ChatAutoScroll'

interface Props {
  // 消息侧贴底指纹（消息条数、最后一条文本长度、思考开关），由 ChatMessageList 传入
  messageTick: string
  // 用户消息条数：发送新消息后恢复自动跟随
  userMessageCount: number
  // 是否启用自动跟随
  active: boolean
}

// 自动贴底的订阅壳：把 trace 指纹单独在这里订阅，流式思考时只重渲染本组件与 ChatAutoScroll，
// ChatAutoScroll 仍只保留一个实例，跟随/打断状态不分裂
function TraceAutoScroll({
  messageTick,
  userMessageCount,
  active,
}: Props): ReactElement | null {
  // trace 侧指纹：条目数、最后一项序列化长度、running 状态，等价原来 followTick 里对 trace 的算法
  const traceTick = useLessonStore((s) => {
    const trace = s.chatTrace
    const lastItem = trace?.items[trace.items.length - 1]
    return [
      trace?.items.length ?? 0,
      lastItem ? JSON.stringify(lastItem).length : 0,
      trace?.running ? 'running' : '',
    ].join(':')
  })

  // 流式正文长度指纹：只订阅长度，每次增量变化触发贴底而不订阅整段文本
  const streamingLength = useLessonStore((s) => s.streamingReply?.text.length ?? 0)

  return (
    <ChatAutoScroll
      tick={`${messageTick}:${traceTick}:${streamingLength}`}
      userMessageCount={userMessageCount}
      active={active}
    />
  )
}

export default memo(TraceAutoScroll)
