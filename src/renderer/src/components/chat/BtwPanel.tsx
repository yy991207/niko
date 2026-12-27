import { useEffect, useRef, type ReactElement } from 'react'
import { Loader2, MessageCircleQuestion, X } from 'lucide-react'
import type { BtwMessage } from '@shared/schemas/agent.schema'
import { useLessonStore } from '@renderer/stores/useLessonStore'
import ChatMessage from './ChatMessage'

// 单条旁路问答：问题和回答直接复用主对话消息组件渲染，保证排版、Markdown、操作行一致
function BtwMessageItem({ message }: { message: BtwMessage }): ReactElement {
  const isPending = message.status === 'pending'
  const answerText =
    message.status === 'error' ? message.answer || '回答失败，请重试' : message.answer
  return (
    <div className="flex flex-col gap-2">
      <ChatMessage
        messageId={`btw-user-${message.id}`}
        role="user"
        text={message.question}
        createdAt={message.created_at}
      />
      {isPending && !answerText ? (
        <div className="flex items-center gap-1.5 px-1 text-[13px] leading-5 text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          正在回答…
        </div>
      ) : (
        <ChatMessage
          messageId={`btw-assistant-${message.id}`}
          role="assistant"
          text={answerText}
          createdAt={message.created_at}
          deferActions={isPending}
        />
      )}
      {isPending && answerText && (
        <div className="flex items-center gap-1.5 px-1 text-[12px] leading-4 text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          正在回答…
        </div>
      )}
    </div>
  )
}

// 对话区右上角的旁路问答弹窗：只展示消息，提问统一走底部输入框的 /btw 命令
export default function BtwPanel(): ReactElement | null {
  const btwMessages = useLessonStore((s) => s.btwMessages)
  const btwPanelOpen = useLessonStore((s) => s.btwPanelOpen)
  const btwError = useLessonStore((s) => s.btwError)
  const openBtwPanel = useLessonStore((s) => s.openBtwPanel)
  const closeBtwPanel = useLessonStore((s) => s.closeBtwPanel)
  const listRef = useRef<HTMLDivElement>(null)

  // 新消息或流式正文到达时自动滚到底部
  useEffect(() => {
    if (!btwPanelOpen) return
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [btwMessages, btwPanelOpen])

  // 面板关闭时保留右上角入口，有历史旁路消息才显示
  if (!btwPanelOpen) {
    if (btwMessages.length === 0) return null
    return (
      <button
        type="button"
        onClick={openBtwPanel}
        className="absolute right-4 top-14 z-30 flex items-center gap-1.5 rounded-full border border-border bg-white px-3 py-1.5 text-[12px] font-medium text-foreground shadow-[0_2px_10px_rgba(0,0,0,0.06)] transition-colors hover:bg-[#f7f7f7]"
      >
        <MessageCircleQuestion className="size-3.5 text-muted-foreground" />
        旁路问答 {btwMessages.length}
      </button>
    )
  }

  return (
    <div className="absolute right-4 top-14 z-30 flex max-h-[60vh] w-[360px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-xl border border-border bg-white shadow-[0_8px_28px_rgba(0,0,0,0.10)]">
      <div className="flex shrink-0 items-center justify-between gap-2 px-3.5 pb-1 pt-2.5">
        <span className="text-[13px] font-semibold text-foreground">旁路问答 /btw</span>
        <button
          type="button"
          onClick={closeBtwPanel}
          aria-label="关闭旁路问答"
          title="关闭"
          className="-mr-1 flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[#f2f2f2] hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3">
        {btwMessages.length === 0 ? (
          <p className="py-6 text-center text-[12px] text-muted-foreground">还没有旁路提问</p>
        ) : (
          <div className="flex flex-col gap-4">
            {btwMessages.map((message) => (
              <BtwMessageItem key={message.id} message={message} />
            ))}
          </div>
        )}
      </div>
      {btwError && (
        <div
          role="alert"
          className="shrink-0 px-3.5 pb-1 text-[12px] leading-4 text-destructive"
        >
          {btwError}
        </div>
      )}
      <div className="shrink-0 px-3.5 pb-2.5 text-[11px] leading-4 text-muted-foreground">
        在输入框输入 /btw 提问
      </div>
    </div>
  )
}
