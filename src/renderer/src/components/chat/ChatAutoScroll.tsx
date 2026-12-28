import { useEffect, useRef, type ReactElement } from 'react'
import { useMessageScroller } from '../ui/message-scroller'

// 用户点击展开/收起思考过程时派发到 window 的自定义事件：暂停对话区自动贴底
export const CHAT_FOLLOW_PAUSE_EVENT = 'tutor:chat-follow-pause'

// 暂停贴底的保持时长：略大于 Collapsible 展开 220ms 动画，
// 避免动画期间 onScroll 把 followRef 置回 true 后立刻贴底，与 ChatTrace 的标题锚定抢 scrollTop
const FOLLOW_PAUSE_MS = 300

interface Props {
  // 内容变化指纹（消息长度、思考过程、卡片数量等），变化时尝试贴底
  tick: string
  // 用户消息条数：发送新消息后恢复自动跟随
  userMessageCount: number
  // 是否启用自动跟随（默认会话页不渲染消息列表时传 false）
  active: boolean
}

// 对话流自动贴底：MessageScrollerProvider 不再开启库的 autoScroll（库的 resize/content 变化自动
// scrollToEnd 会与 ChatTrace 展开时的标题锚定互相拉扯，出现「先滚走再回来」），
// 因此贴底跟随统一由本组件驱动：LLM 思考、回复和课程卡片更新时保持底部可见；
// 内容/视口尺寸变化（ResizeObserver）同样贴底；用户向上滚动/触摸即打断跟随，
// 展开/收起思考过程时通过 CHAT_FOLLOW_PAUSE_EVENT 暂停，滚回底部或发送新消息后恢复
export default function ChatAutoScroll({
  tick,
  userMessageCount,
  active,
}: Props): ReactElement | null {
  const { scrollToEnd } = useMessageScroller()
  const followRef = useRef(true)
  const lastUserCountRef = useRef(userMessageCount)
  // 暂停贴底的截止时间戳：只用于屏蔽动画窗口内的贴底，不改变 followRef 的打断/恢复语义
  const pauseUntilRef = useRef(0)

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

  // 用户手动展开/收起思考过程时暂停跟随，避免把页面拽回底部
  useEffect(() => {
    const onPause = (): void => {
      followRef.current = false
      pauseUntilRef.current = performance.now() + FOLLOW_PAUSE_MS
    }
    window.addEventListener(CHAT_FOLLOW_PAUSE_EVENT, onPause)
    return () => window.removeEventListener(CHAT_FOLLOW_PAUSE_EVENT, onPause)
  }, [])

  // 发送新消息后恢复自动跟随（用户此前上翻查看历史也不再停留）
  useEffect(() => {
    if (userMessageCount > lastUserCountRef.current) {
      followRef.current = true
      pauseUntilRef.current = 0
      if (active) scrollToEnd({ behavior: 'auto' })
    }
    lastUserCountRef.current = userMessageCount
  }, [userMessageCount, active, scrollToEnd])

  // 内容更新后贴底：发送新消息时立刻滚动一次，让气泡与输入框的衔接不等下一帧；
  // 流式思考/回复更新时等一帧让 DOM 高度稳定再滚，避免滚到旧高度
  useEffect(() => {
    if (!active || !followRef.current || performance.now() < pauseUntilRef.current) return
    const frame = requestAnimationFrame(() => {
      if (followRef.current && performance.now() >= pauseUntilRef.current) {
        scrollToEnd({ behavior: 'auto' })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [tick, active, scrollToEnd])

  // 内容/视口尺寸变化时贴底：替代原库 autoScroll 的 resize 跟随，流式展开、卡片插入等高度变化仍保持底部可见；
  // scrollToEnd 只改 scrollTop 不改尺寸，不会触发循环；同帧多次尺寸变化合并到一个 rAF
  useEffect(() => {
    if (!active || typeof ResizeObserver === 'undefined') return
    const viewport = document.querySelector(
      '[data-slot="message-scroller-viewport"]'
    ) as HTMLElement | null
    const content = document.querySelector(
      '[data-slot="message-scroller-content"]'
    ) as HTMLElement | null
    if (!viewport || !content) return
    let frame = 0
    const scheduleFollow = (): void => {
      if (!followRef.current || performance.now() < pauseUntilRef.current) return
      if (frame !== 0) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (!followRef.current || performance.now() < pauseUntilRef.current) return
        scrollToEnd({ behavior: 'auto' })
      })
    }
    const observer = new ResizeObserver(scheduleFollow)
    observer.observe(content)
    observer.observe(viewport)
    return () => {
      observer.disconnect()
      if (frame !== 0) cancelAnimationFrame(frame)
    }
  }, [active, scrollToEnd])

  return null
}
