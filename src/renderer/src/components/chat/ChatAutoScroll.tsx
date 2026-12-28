import { useEffect, useRef, type ReactElement } from 'react'
import { useMessageScroller } from '../ui/message-scroller'

interface Props {
  // 内容变化指纹（消息长度、思考过程、卡片数量等），变化时尝试贴底
  tick: string
  // 用户消息条数：发送新消息后恢复自动跟随
  userMessageCount: number
  // 是否启用自动跟随（默认会话页不渲染消息列表时传 false）
  active: boolean
}

// 对话流自动贴底：LLM 思考、回复和课程卡片更新时保持底部可见；
// 用户向上滚动/触摸即打断跟随，滚回底部或发送新消息后恢复
export default function ChatAutoScroll({
  tick,
  userMessageCount,
  active,
}: Props): ReactElement | null {
  const { scrollToEnd } = useMessageScroller()
  const followRef = useRef(true)
  const lastUserCountRef = useRef(userMessageCount)

  // 监听用户滚动意图：向上滚轮、触摸或上翻按键暂停跟随；滚回底部附近自动恢复
  useEffect(() => {
    const el = document.querySelector('[data-slot="message-scroller-viewport"]') as HTMLElement | null
    if (!el) return
    const onWheel = (event: WheelEvent): void => {
      if (event.deltaY < 0) followRef.current = false
    }
    const onTouchMove = (): void => {
      followRef.current = false
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'ArrowUp' || event.key === 'PageUp' || event.key === 'Home') {
        followRef.current = false
      }
    }
    const onScroll = (): void => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight <= 24) followRef.current = true
    }
    el.addEventListener('wheel', onWheel, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    el.addEventListener('keydown', onKeyDown)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('keydown', onKeyDown)
      el.removeEventListener('scroll', onScroll)
    }
  }, [])

  // 发送新消息后恢复自动跟随（用户此前上翻查看历史也不再停留）
  useEffect(() => {
    if (userMessageCount > lastUserCountRef.current) followRef.current = true
    lastUserCountRef.current = userMessageCount
  }, [userMessageCount])

  // 内容更新后贴底：发送新消息时立刻滚动一次，让气泡与输入框的衔接不等下一帧；
  // 流式思考/回复更新时等一帧让 DOM 高度稳定再滚，避免滚到旧高度
  useEffect(() => {
    if (!active || !followRef.current) return
    if (userMessageCount > lastUserCountRef.current) {
      scrollToEnd({ behavior: 'auto' })
    }
    const frame = requestAnimationFrame(() => {
      if (followRef.current) scrollToEnd({ behavior: 'auto' })
    })
    return () => cancelAnimationFrame(frame)
  }, [tick, userMessageCount, active, scrollToEnd])

  return null
}
