import { Fragment, memo, useMemo, type ReactElement } from 'react'
import { CircleAlert, TriangleAlert } from 'lucide-react'
import type { ArtifactDTO, ChatImageMeta } from '@shared/schemas/ipc'
import type {
  CompactingPayload,
  SessionTokenUsage,
  TraceItem,
} from '@shared/schemas/agent.schema'
import type { A2uiActionPayload } from '@renderer/utils/a2ui'
import type { ChatMessage as ChatMessageRecord } from '../../stores/useLessonStore'
import { Button } from '../ui/button'
import StatusBanner from './StatusBanner'
import ChatMessage, { ChatMessageActions } from './ChatMessage'
import ChatTrace from './ChatTrace'
import ChatAutoScroll from './ChatAutoScroll'
import UserMessageToc from './UserMessageToc'
import ArtifactToc from './ArtifactToc'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '../ui/message-scroller'
import ArtifactCard from '../artifacts/ArtifactCard'
import { Message, MessageContent } from '../ui/message'

interface ChatMessageListProps {
  messages: ChatMessageRecord[]
  chatThinking: boolean
  chatTrace: { items: TraceItem[]; durationMs: number; running: boolean; traceKey: string } | null
  compacting: boolean
  compactingMessage: string | null
  compactingInfo: CompactingPayload | null
  tokenUsage: SessionTokenUsage | null
  sessionArtifacts: ArtifactDTO[]
  chatSpeech: { messageId: string; phase: 'loading' | 'playing' } | null
  error: string | null
  errorCode: string | null
  previewArtifactId: string | null
  previewableAttachmentNames: Set<string>
  chatWidth: number
  // 以下回调由 StudyPage 用 useCallback 固定引用，打字时不会产生新引用
  onRetryError: () => void
  onOpenSettings: () => void
  onClearError: () => void
  onPreviewArtifact: (fileName: string) => void
  onToggleArtifactPreview: (artifactId: string) => void
  onEditMessage: (text: string, messageId: string, images?: ChatImageMeta[]) => void
  onRetryReply: (assistantMessageId: string, promptText: string) => void
  onA2uiAction: (action: A2uiActionPayload) => void
  onSpeakMessage: (messageId: string, text: string) => void
}

// 对话消息区：从 StudyPage 拆出并用 memo 隔离，输入框草稿（drafts）变化时不重渲染整段历史消息
function ChatMessageList({
  messages,
  chatThinking,
  chatTrace,
  compacting,
  compactingMessage,
  compactingInfo,
  tokenUsage,
  sessionArtifacts,
  chatSpeech,
  error,
  errorCode,
  previewArtifactId,
  previewableAttachmentNames,
  chatWidth,
  onRetryError,
  onOpenSettings,
  onClearError,
  onPreviewArtifact,
  onToggleArtifactPreview,
  onEditMessage,
  onRetryReply,
  onA2uiAction,
  onSpeakMessage,
}: ChatMessageListProps): ReactElement {
  // 用户发言目录：只列真实用户消息（跳过占位与产物消息），文本压成单行
  const userTocItems = useMemo(
    () =>
      messages
        .filter(
          (m) =>
            m.role === 'user' &&
            m.kind === 'text' &&
            m.text.trim() !== '' &&
            m.text !== '我来看看…'
        )
        .map((m) => ({ id: m.id, text: m.text.replace(/\s+/g, ' ').trim() })),
    [messages]
  )

  // 自动贴底的内容指纹：消息文本、思考过程变化时都会改变
  const lastMessage = messages[messages.length - 1]
  const lastTraceItem = chatTrace?.items[chatTrace.items.length - 1]
  const followTick = [
    messages.length,
    lastMessage?.text.length ?? 0,
    chatTrace?.items.length ?? 0,
    lastTraceItem ? JSON.stringify(lastTraceItem).length : 0,
    chatThinking ? 'thinking' : '',
  ].join(':')
  const userMessageCount = messages.reduce((count, item) => count + (item.role === 'user' ? 1 : 0), 0)

  // 可见消息与产物挂载位置：只依赖消息、产物列表与生成态，不随输入框变化
  const { visibleMessages, lastAssistantId, artifactsAfter, trailingArtifacts } = useMemo(() => {
    // 占位消息（“我来看看…”与空文本）只在等待期间由加载提示承担；带思考过程的消息即使正文为空也要展示
    const isVisibleMessage = (m: ChatMessageRecord): boolean =>
      m.kind === 'compact' ||
      (m.kind !== 'artifact' &&
        ((m.text.trim() !== '' && m.text !== '我来看看…') || (m.trace?.length ?? 0) > 0))
    const visible = messages.filter(isVisibleMessage)
    // 只有最新一条 AI 回复显示重试按钮，历史回复不显示：
    // 必须是可见消息的最后一条，且当前没有正在进行的生成（生成中的回复还没进入 messages）
    const lastVisible = visible[visible.length - 1]
    const lastAssistant =
      !chatThinking && lastVisible?.role === 'assistant' ? lastVisible.id : undefined
    const artifactsById = new Map(sessionArtifacts.map((art) => [art.id, art]))
    // 产物卡片固定跟在它所在那一轮（同一条用户消息之后）的最后一条 AI 回复后面，不受后续新消息影响
    const after = new Map<string, ArtifactDTO[]>()
    const placed = new Set<string>()
    messages.forEach((m, i) => {
      if (m.kind !== 'artifact' || !m.artifactId) return
      const art = artifactsById.get(m.artifactId)
      if (!art) return
      // 锚点：本轮里排在产物消息之后的最后一条可见回复；本轮还没回复时退回本轮的用户消息
      let anchorId: string | null = null
      for (let j = i + 1; j < messages.length; j += 1) {
        const next = messages[j]
        if (next.role === 'user') break
        if (isVisibleMessage(next)) {
          anchorId = next.id
        }
      }
      if (!anchorId) {
        for (let j = i - 1; j >= 0; j -= 1) {
          if (messages[j].role === 'user') {
            anchorId = messages[j].id
            break
          }
        }
      }
      if (!anchorId) return
      const list = after.get(anchorId) ?? []
      list.push(art)
      after.set(anchorId, list)
      placed.add(art.id)
    })
    // 没有对应产物消息的产物（手动添加到会话的）统一放在消息流末尾
    const trailing = sessionArtifacts.filter((art) => !placed.has(art.id))
    return {
      visibleMessages: visible,
      lastAssistantId: lastAssistant,
      artifactsAfter: after,
      trailingArtifacts: trailing,
    }
  }, [messages, sessionArtifacts, chatThinking])

  // 预计算每条可见消息之前最近的一条有效用户发言，供重试复用；
  // 原实现按消息回溯切片查找是 O(n^2)，这里一次遍历得到等价结果
  const previousUserTexts = useMemo(() => {
    const result: Array<string | undefined> = new Array(visibleMessages.length)
    let lastUserText: string | undefined
    for (let i = 0; i < visibleMessages.length; i += 1) {
      // 先记下当前消息之前的结果，再看当前消息是否刷新「最近一条有效用户发言」
      result[i] = lastUserText
      const item = visibleMessages[i]
      if (
        item.role === 'user' &&
        item.kind === 'text' &&
        item.text.trim() !== '' &&
        item.text !== '我来看看…'
      ) {
        lastUserText = item.text
      }
    }
    return result
  }, [visibleMessages])

  // 某条消息的点读语音状态：非当前朗读中的消息返回 null
  const speakPhaseOf = (messageId: string): 'loading' | 'playing' | null =>
    chatSpeech?.messageId === messageId ? chatSpeech.phase : null

  // 产物卡片本体（不带滚动项包裹）：和本轮回复的操作行一起放进同一个滚动项
  const renderArtifactCardBody = (art: ArtifactDTO): ReactElement => (
    <Message key={`artifact-${art.id}`}>
      <MessageContent>
        <ArtifactCard
          artifact={art}
          open={previewArtifactId === art.id}
          onOpen={() => onToggleArtifactPreview(art.id)}
        />
      </MessageContent>
    </Message>
  )

  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <MessageScroller>
        <ChatAutoScroll tick={followTick} userMessageCount={userMessageCount} active />
        <MessageScrollerViewport>
          <MessageScrollerContent className="mx-auto w-full max-w-[760px] gap-6 px-6 py-6">
            {/* 错误提示条 */}
            {error && (
              <StatusBanner
                tone={errorCode === 'TTS_FAILED' ? 'warning' : 'danger'}
                role="alert"
                icon={errorCode === 'TTS_FAILED' ? <TriangleAlert /> : <CircleAlert />}
                actions={
                  <>
                    {errorCode === 'TTS_FAILED' && (
                      <Button size="sm" variant="outline" onClick={onRetryError}>
                        重试语音
                      </Button>
                    )}
                    {errorCode === 'NOT_CONFIGURED' && (
                      <Button size="sm" variant="outline" onClick={onOpenSettings}>
                        去设置
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={onClearError}>
                      关闭
                    </Button>
                  </>
                }
              >
                {error}
              </StatusBanner>
            )}

            {visibleMessages.map((message, index) => {
              // 重试：找到该 AI 回复之前最近的一条用户消息并重新发送
              const previousUserText =
                message.role === 'assistant' ? previousUserTexts[index] : undefined
              const turnArtifacts = artifactsAfter.get(message.id) ?? []
              // 重试仅对可见消息列表中最后一条 AI 回复开放
              const retryAction =
                message.role === 'assistant' &&
                message.id === lastAssistantId &&
                previousUserText
                  ? () => onRetryReply(message.id, previousUserText)
                  : undefined
              // 本轮带产物时：操作行（时间/复制/朗读/赞踩/重试）延后到产物卡片下方渲染
              const deferActions = message.role === 'assistant' && turnArtifacts.length > 0
              return (
                <Fragment key={message.id}>
                  <MessageScrollerItem messageId={message.id} scrollAnchor={message.role === 'user'}>
                    <ChatMessage
                      messageId={message.id}
                      role={message.role}
                      kind={message.kind}
                      text={message.text}
                      createdAt={message.createdAt}
                      images={message.images}
                      trace={message.trace}
                      traceMs={message.traceMs}
                      ttftMs={message.ttftMs}
                      outputTokens={message.outputTokens}
                      durationMs={message.durationMs}
                      previewableAttachments={previewableAttachmentNames}
                      onPreviewArtifact={onPreviewArtifact}
                      actionsBusy={chatThinking}
                      onEdit={
                        message.role === 'user' && message.kind === 'text'
                          ? onEditMessage
                          : undefined
                      }
                      onRetry={retryAction}
                      onA2uiAction={message.role === 'assistant' ? onA2uiAction : undefined}
                      speakPhase={speakPhaseOf(message.id)}
                      onSpeak={
                        message.role === 'assistant'
                          ? () => onSpeakMessage(message.id, message.text)
                          : undefined
                      }
                      deferActions={deferActions}
                    />
                  </MessageScrollerItem>
                  {turnArtifacts.map((art) => (
                    <MessageScrollerItem key={`artifact-${art.id}`} messageId={`artifact-${art.id}`}>
                      {renderArtifactCardBody(art)}
                    </MessageScrollerItem>
                  ))}
                  {deferActions && (
                    <MessageScrollerItem>
                      <ChatMessageActions
                        messageId={message.id}
                        text={message.text}
                        createdAt={message.createdAt}
                        speakPhase={speakPhaseOf(message.id)}
                        onSpeak={() => onSpeakMessage(message.id, message.text)}
                        onRetry={retryAction}
                        actionsBusy={chatThinking}
                        ttftMs={message.ttftMs}
                        outputTokens={message.outputTokens}
                        durationMs={message.durationMs}
                      />
                    </MessageScrollerItem>
                  )}
                </Fragment>
              )
            })}
            {trailingArtifacts.map((art) => (
              <MessageScrollerItem key={`artifact-${art.id}`} messageId={`artifact-${art.id}`}>
                {renderArtifactCardBody(art)}
              </MessageScrollerItem>
            ))}
            {/* 压缩进行中：先在对话区展示 /compact 气泡与压缩动画卡片，完成后由数据库记录接管 */}
            {compacting && (
              <>
                <MessageScrollerItem messageId="compact-pending-user" scrollAnchor>
                  <ChatMessage
                    messageId="compact-pending-user"
                    role="user"
                    kind="compact"
                    text="/compact"
                  />
                </MessageScrollerItem>
                <MessageScrollerItem messageId="compact-pending-card">
                  <ChatMessage
                    messageId="compact-pending-card"
                    role="assistant"
                    kind="compact"
                    text=""
                    compactStatus={compactingMessage}
                    contextTokens={
                      compactingInfo?.contextTokens ?? tokenUsage?.context_tokens ?? null
                    }
                    contextWindow={compactingInfo?.contextWindow ?? tokenUsage?.context_window}
                  />
                </MessageScrollerItem>
              </>
            )}

            {/* 进行中的思考过程：等待回复时直接显示思考面板，随步骤实时更新 */}
            {chatThinking && (
              <MessageScrollerItem>
                <ChatTrace
                  items={chatTrace?.items ?? []}
                  durationMs={chatTrace?.durationMs ?? 0}
                  running={chatTrace ? chatTrace.running : true}
                  traceKey={chatTrace?.traceKey}
                  className="min-w-0 flex-1"
                />
              </MessageScrollerItem>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
        {/* 左侧悬浮的会话产物目录：列出当前会话中所有保存的产物，点击跳到对话流里对应的产物卡片 */}
        {chatWidth >= 824 && <ArtifactToc items={sessionArtifacts} activeId={previewArtifactId} />}
        {/* 右侧悬浮的用户发言目录：只有对话区两侧留出空白（正文居中 760px 之外）才显示，避免刻度压到右对齐的用户消息气泡 */}
        {chatWidth >= 824 && <UserMessageToc items={userTocItems} />}
      </MessageScroller>
    </MessageScrollerProvider>
  )
}

// 浅比较即可：props 全部为 state/useMemo/store 切片或 useCallback 回调，打字时引用不变
export default memo(ChatMessageList)
