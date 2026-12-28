import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactElement } from 'react'
import { CircleAlert, PanelLeft, TriangleAlert } from 'lucide-react'
import type { ArtifactDTO, ChatImageMeta } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { cn } from '@renderer/lib/utils'
import { Button } from '../components/ui/button'
import { ScrollArea } from '../components/ui/scroll-area'
import ConfirmDialog from '../components/common/ConfirmDialog'
import StatusBanner from '../components/chat/StatusBanner'
import ChatMessage, { ChatMessageActions } from '../components/chat/ChatMessage'
import ChatTrace from '../components/chat/ChatTrace'
import ChatComposer from '../components/chat/ChatComposer'
import BtwPanel from '../components/chat/BtwPanel'
import UserMessageToc from '../components/chat/UserMessageToc'
import ArtifactToc from '../components/chat/ArtifactToc'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '../components/ui/message-scroller'
import ArtifactCard from '../components/artifacts/ArtifactCard'
import ArtifactPreviewPanel from '../components/artifacts/ArtifactPreviewPanel'
import ChatAutoScroll from '../components/chat/ChatAutoScroll'
import { Message, MessageContent } from '../components/ui/message'
import { formatA2uiActionMessage, type A2uiActionPayload } from '@renderer/utils/a2ui'
import {
  getLibraryAttachment,
  isImageFile,
  normalizeAttachmentFile,
  parseChatMessageAttachments,
  prepareChatAttachments,
  prepareChatImages,
  type ChatAttachmentPayload,
} from '@renderer/utils/chatAttachments'
import { loadChatImage } from '@renderer/utils/chatImageCache'
import type { ChatImage } from '@shared/schemas/event.schema'

interface Props {
  onOpenSettings: () => void
  onToggleSidebar: () => void
  // 左侧栏是否展开：收起后左上角需要给 macOS 红黄绿控制按钮留出空间
  sidebarOpen: boolean
}

const EXAMPLES = [
  '七年级数学上册 1.2.3 相反数',
  '七年级数学上册 1.2.4 绝对值',
  '七年级数学上册 1.1 正数和负数',
]

const CHAT_MAX_LENGTH = 10000

// 产物在附件清单里展示的文件名：优先取 SQLite 虚拟路径最后一段
function artifactFileName(artifact: ArtifactDTO): string {
  return artifact.path?.split('/').pop() || `${artifact.title || '未命名产物'}.${artifact.format}`
}

export default function StudyPage({ onOpenSettings, onToggleSidebar, sidebarOpen }: Props): ReactElement {
  const sessionId = useLessonStore((s) => s.sessionId)
  const chapterInput = useLessonStore((s) => s.chapterInput)
  const sessionArtifacts = useLessonStore((s) => s.sessionArtifacts)
  const messages = useLessonStore((s) => s.messages)
  const error = useLessonStore((s) => s.error)
  const errorCode = useLessonStore((s) => s.errorCode)
  const restoreActiveSession = useLessonStore((s) => s.restoreActiveSession)
  const clearError = useLessonStore((s) => s.clearError)
  const retryError = useLessonStore((s) => s.retryError)
  const sendConversation = useLessonStore((s) => s.sendConversation)
  const conversationQueue = useLessonStore((s) => s.conversationQueue)
  const enqueueConversation = useLessonStore((s) => s.enqueueConversation)
  const removeQueuedMessage = useLessonStore((s) => s.removeQueuedMessage)
  const clearConversationQueue = useLessonStore((s) => s.clearConversationQueue)
  const regenerateReply = useLessonStore((s) => s.regenerateReply)
  const stopConversation = useLessonStore((s) => s.stopConversation)
  const chatThinking = useLessonStore((s) => s.chatThinking)
  const compacting = useLessonStore((s) => s.compacting)
  const compactingMessage = useLessonStore((s) => s.compactingMessage)
  const compactingInfo = useLessonStore((s) => s.compactingInfo)
  const compactSession = useLessonStore((s) => s.compactSession)
  const chatTrace = useLessonStore((s) => s.chatTrace)
  const tokenUsage = useLessonStore((s) => s.tokenUsage)
  const chatSpeech = useLessonStore((s) => s.chatSpeech)
  const speakChatMessage = useLessonStore((s) => s.speakChatMessage)
  const btwError = useLessonStore((s) => s.btwError)
  const btwPending = useLessonStore((s) => s.btwMessages.some((item) => item.status === 'pending'))
  const sendBtw = useLessonStore((s) => s.sendBtw)

  // 当前会话草稿（含未发送文字与图片/文件附件）按会话 id 隔离存储；新会话使用 '__new__' 草稿 key
  const draftKey = sessionId ?? '__new__'
  interface ComposerDraft {
    text: string
    files: File[]
  }
  const [drafts, setDrafts] = useState<Record<string, ComposerDraft>>({})
  const draft = drafts[draftKey] ?? { text: '', files: [] }
  const input = draft.text
  const setInput = (value: string): void => {
    setDrafts((prev) => {
      const current = prev[draftKey] ?? { text: '', files: [] }
      if (current.text === value) return prev
      return { ...prev, [draftKey]: { ...current, text: value } }
    })
  }
  const setDraftFiles = (updater: (files: File[]) => File[]): void => {
    setDrafts((prev) => {
      const current = prev[draftKey] ?? { text: '', files: [] }
      const nextFiles = updater(current.files)
      if (nextFiles === current.files) return prev
      return { ...prev, [draftKey]: { ...current, files: nextFiles } }
    })
  }
  // 每个会话待发送附件注入：按 draftKey 记录注入 token，切换会话时只注入目标会话的 File[]
  const [injectedFiles, setInjectedFiles] = useState<{ token: number; files: File[] } | null>(null)
  const injectionTokenRef = useRef(0)
  // 点击加号选择本地文件/资料库附件时，同步写入当前会话草稿，切走再切回仍保留
  const handleDraftFilesChange = (files: File[]): void => {
    setDraftFiles(() => files)
  }

  // 切换会话时按目标会话草稿恢复附件：草稿 key 变化时把存储的 File[] 注入输入框，避免串台
  useEffect(() => {
    injectionTokenRef.current += 1
    setInjectedFiles({ token: injectionTokenRef.current, files: draft.files })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey])

  // 发送成功后清空当前会话草稿（文字与附件），避免已发送附件残留在输入框
  const clearDraftAfterSend = (): void => {
    setDrafts((prev) => {
      const current = prev[draftKey]
      if (!current || (current.text === '' && current.files.length === 0)) return prev
      return { ...prev, [draftKey]: { text: '', files: [] } }
    })
    injectionTokenRef.current += 1
    setInjectedFiles({ token: injectionTokenRef.current, files: [] })
  }
  // /btw 空问题等本地校验提示，显示在输入框底部提示行
  const [btwNotice, setBtwNotice] = useState<string | null>(null)
  // 正在编辑的历史用户消息 id；非空时发送会走编辑重发确认流程
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [confirmEditOpen, setConfirmEditOpen] = useState(false)
  // 当前在右侧面板预览的产物 id：点击对话流产物卡片打开，不离开学习页
  const [previewArtifactId, setPreviewArtifactId] = useState<string | null>(null)
  // 资料库全部产物：用于把消息里的资料库文档附件映射回产物并打开右侧预览
  const [libraryArtifacts, setLibraryArtifacts] = useState<ArtifactDTO[]>([])
  // 非当前会话的资料库产物（跨会话预览时补进预览面板的产物列表）
  const [externalPreviewArtifact, setExternalPreviewArtifact] = useState<ArtifactDTO | null>(null)
  // 待确认的编辑内容与附件：确认弹窗期间保留，取消后可继续修改
  const pendingEditRef = useRef<{
    value: string
    images: ChatImage[]
    imagePreviewUrls: string[]
    attachments: ChatAttachmentPayload[]
  } | null>(null)
  // 注入输入框的待发送图片（复制/编辑历史带图消息时从 sqlite 取回原图）：token 自增触发输入框追加
  const inputRef = useRef<HTMLTextAreaElement>(null)
  // 对话区当前宽度：只有够宽时才显示右侧悬浮的用户发言目录，避免盖住消息正文
  const chatSectionRef = useRef<HTMLElement>(null)
  const [chatWidth, setChatWidth] = useState(0)
  // 右侧产物预览面板宽度：可左右拖动调整，默认 46%（最大 720px），持久化到 localStorage
  const [previewWidth, setPreviewWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('study.previewWidth'))
    return Number.isFinite(saved) && saved >= 320 && saved <= 900 ? saved : 0
  })
  // 预览面板按 id 从当前会话产物（以及跨会话打开的资料库产物）中取最新数据
  const previewArtifact = previewArtifactId
    ? (sessionArtifacts.find((artifact) => artifact.id === previewArtifactId) ??
      (externalPreviewArtifact?.id === previewArtifactId ? externalPreviewArtifact : null))
    : null
  // 预览面板里可切换的产物列表：跨会话产物临时并入
  const previewPanelArtifacts = useMemo(() => {
    if (
      !externalPreviewArtifact ||
      sessionArtifacts.some((artifact) => artifact.id === externalPreviewArtifact.id)
    ) {
      return sessionArtifacts
    }
    return [...sessionArtifacts, externalPreviewArtifact]
  }, [sessionArtifacts, externalPreviewArtifact])
  // 消息附件里可点击右侧预览的资料库文档文件名集合
  const previewableAttachmentNames = useMemo(
    () => new Set([...sessionArtifacts, ...libraryArtifacts].map(artifactFileName)),
    [sessionArtifacts, libraryArtifacts]
  )

  useEffect(() => {
    // 页面刷新/重开后恢复上次打开的会话与进行中状态
    void restoreActiveSession()
  }, [restoreActiveSession])

  // 刷新资料库产物列表，供消息附件映射回产物预览
  useEffect(() => {
    let cancelled = false
    void window.tutorApi
      .listArtifacts()
      .then((list) => {
        if (!cancelled) setLibraryArtifacts(list)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [sessionId, sessionArtifacts])

  // 点击资料库文档附件：按文件名匹配产物并在右侧打开预览
  const openArtifactByName = async (fileName: string): Promise<void> => {
    let found =
      sessionArtifacts.find((artifact) => artifactFileName(artifact) === fileName) ??
      libraryArtifacts.find((artifact) => artifactFileName(artifact) === fileName)
    if (!found) {
      try {
        const all = await window.tutorApi.listArtifacts()
        setLibraryArtifacts(all)
        found = all.find((artifact) => artifactFileName(artifact) === fileName)
      } catch {
        // 读取资料库失败时不打开预览
      }
    }
    if (!found) return
    if (sessionArtifacts.some((artifact) => artifact.id === found.id)) {
      setExternalPreviewArtifact(null)
    } else {
      setExternalPreviewArtifact(found)
    }
    setPreviewArtifactId(found.id)
  }

  useEffect(() => {
    const el = chatSectionRef.current
    if (!el) return
    // 先同步量一次当前宽度，后续宽度变化交给 ResizeObserver
    setChatWidth(el.getBoundingClientRect().width)
    const observer = new ResizeObserver((entries) => {
      setChatWidth(entries[0]?.contentRect.width ?? 0)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // 拖动对话区与右侧预览面板之间的分隔条，实时改变预览宽度
  const beginResizePreview = (event: ReactMouseEvent): void => {
    event.preventDefault()
    const handle = event.currentTarget as HTMLElement
    // 参考左侧栏：以当前预览面板实际宽度为起点，随鼠标横向位移连续变化
    const panel = handle.nextElementSibling as HTMLElement | null
    const containerWidth =
      handle.parentElement?.getBoundingClientRect().width ?? window.innerWidth
    const startX = event.clientX
    const startWidth = panel?.getBoundingClientRect().width ?? Math.min(720, containerWidth * 0.46)
    const maxWidth = Math.max(320, Math.min(900, containerWidth - 360 - 5))
    const onMove = (ev: MouseEvent): void => {
      const next = Math.min(maxWidth, Math.max(320, startWidth + startX - ev.clientX))
      setPreviewWidth(next)
      localStorage.setItem('study.previewWidth', String(next))
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.userSelect = ''
    }
    document.body.style.userSelect = 'none'
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  // 切换会话后退出编辑态并聚焦输入框（消息滚动跟随由 MessageScroller 处理）；草稿由 draftKey 自动切换
  useEffect(() => {
    setEditingMessageId(null)
    setConfirmEditOpen(false)
    pendingEditRef.current = null
    setPreviewArtifactId(null)
    setExternalPreviewArtifact(null)
    setBtwNotice(null)
    inputRef.current?.focus()
  }, [sessionId])

  // 统一发送入口：所有用户发言都走普通对话（Pi Agent，带 save_artifact 等工具），已有会话直接续在当前会话里
  const sendPromptText = async (
    value: string,
    images?: ChatImage[],
    imagePreviewUrls?: string[],
    attachments?: ChatAttachmentPayload[]
  ): Promise<void> => {
    if (!value.trim() || chatThinking) return
    setEditingMessageId(null)
    await sendConversation(value, false, images, undefined, imagePreviewUrls, attachments)
  }

  // 输入变化时清掉本地校验提示，避免提示滞留
  const handleInputChange = (value: string): void => {
    setInput(value)
    if (btwNotice) setBtwNotice(null)
  }

  // /compact 立即执行上下文压缩：清空输入框并直接调用服务端，回复中先 stop 再 compact，压缩期间不可中断
  const handleCompactCommand = (): void => {
    if (compacting || !sessionId) return
    setInput('')
    setBtwNotice(null)
    setEditingMessageId(null)
    setConfirmEditOpen(false)
    pendingEditRef.current = null
    void compactSession()
  }

  // 发送消息：正文附带文件名与大小清单；图片额外转 base64 随模型请求发送，并保存原图供查看大图
  const handleSend = async (files: File[] = []): Promise<void> => {
    const raw = input.trim()
    // /btw 旁路提问：命令后接空白或结束即命中，不走主对话、不写入主对话流、忽略附件
    if (raw === '/btw' || /^\/btw\s/.test(raw)) {
      const question = raw.slice('/btw'.length).trim()
      if (!question) {
        setBtwNotice('请输入 /btw 后的问题')
        return
      }
      if (!sessionId) {
        setBtwNotice('请先开始对话后再使用旁路提问')
        return
      }
      if (btwPending) {
        setBtwNotice('当前会话已有旁路提问正在进行，请等待回答完成')
        return
      }
      setBtwNotice(null)
      setEditingMessageId(null)
      setConfirmEditOpen(false)
      pendingEditRef.current = null
      setInput('')
      void sendBtw(question)
      return
    }
    // /compact 立即触发压缩：命令后接空白或结束即命中，回复中也可执行
    if (raw === '/compact' || /^\/compact\s/.test(raw)) {
      handleCompactCommand()
      return
    }
    if ((!raw && files.length === 0) || compacting) return
    let prepared: Awaited<ReturnType<typeof prepareChatImages>> = []
    let preparedAttachments: ChatAttachmentPayload[] = []
    try {
      // 图片走内联 base64；非图片附件转 base64 交给主进程落盘，由模型按清单读取
      // 资料库产物附件不内联图片，只传其在 SQLite 里的路径
      prepared = await prepareChatImages(
        files.filter((file) => isImageFile(file) && !getLibraryAttachment(file))
      )
      const nonImageFiles = files.filter((file) => !isImageFile(file))
      preparedAttachments = (await prepareChatAttachments(nonImageFiles)).attachments
    } catch (err) {
      console.error('读取附件失败', err)
      return
    }
    const images = prepared.map((item) => item.chatImage)
    const imagePreviewUrls = prepared.map((item) => item.dataUrl)
    const attachmentText =
      files.length === 0
        ? ''
        : `\n\n[附件]\n${files
            .map((file) => `- ${file.name}（${Math.max(1, Math.round(file.size / 1024))} KB）`)
            .join('\n')}`
    const value = (raw || '请查看我上传的附件。') + attachmentText
    const editTargetId = editingMessageId
    if (editTargetId) {
      // 编辑历史消息重发：目标消息之后还有历史时先弹确认框提示将删除后续对话；
      // 目标就是最后一条（后面没有历史）时直接发送替换，不需要删除确认
      const editIndex = messages.findIndex((m) => m.id === editTargetId)
      // 后续历史只算真实对话与产物卡片，忽略「我来看看…」等仅用于加载态的占位消息
      const hasLaterHistory =
        editIndex >= 0 &&
        messages
          .slice(editIndex + 1)
          .some((m) => m.kind === 'artifact' || (m.text.trim() !== '' && m.text !== '我来看看…'))
      if (hasLaterHistory) {
        pendingEditRef.current = { value, images, imagePreviewUrls, attachments: preparedAttachments }
        setConfirmEditOpen(true)
        return
      }
      setEditingMessageId(null)
      clearDraftAfterSend()
      await sendConversation(value, false, images, editTargetId, imagePreviewUrls, preparedAttachments)
      return
    }
    clearDraftAfterSend()
    // 回复进行中：不打断当前回复，消息加入排队，等 Pi 在下一次模型/工具调用前送达
    if (chatThinking) {
      await enqueueConversation(value, images, preparedAttachments)
      return
    }
    await sendPromptText(value, images, imagePreviewUrls, preparedAttachments)
  }

  // 确认编辑重发：按目标消息 id 截断该条及其后历史并发送，随后退出编辑态
  const handleConfirmEdit = (): void => {
    const pending = pendingEditRef.current
    const targetId = editingMessageId
    pendingEditRef.current = null
    setConfirmEditOpen(false)
    setEditingMessageId(null)
    if (!pending || !targetId) return
    clearDraftAfterSend()
    void sendConversation(
      pending.value,
      false,
      pending.images,
      targetId,
      pending.imagePreviewUrls,
      pending.attachments
    )
  }

  // 取消编辑：清除编辑态，保留输入框内已修改的文案供继续调整
  const handleCancelEdit = (): void => {
    setEditingMessageId(null)
    pendingEditRef.current = null
  }

  // 重试 AI 回复：删除该条及其后历史，用该回复之前最近的一条用户消息重新生成
  const handleRetryReply = (assistantMessageId: string, promptText: string): void => {
    if (chatThinking) return
    setEditingMessageId(null)
    void regenerateReply(assistantMessageId, promptText)
  }

  // 把历史消息里的图片按 imageId 从 sqlite 取回 data URL 并转成 File，发送时复用上传图片的同一套流程
  const loadMessageImageFiles = async (images?: ChatImageMeta[]): Promise<File[]> => {
    if (!images || images.length === 0) return []
    const files = await Promise.all(
      images.map(async (image) => {
        const dataUrl = await loadChatImage(image.id)
        if (!dataUrl) return null
        try {
          const blob = await (await fetch(dataUrl)).blob()
          // 旧消息里的图片名可能缺扩展名，回填时补上，保证重发后仍按图片渲染
          return normalizeAttachmentFile(
            new File([blob], image.name, { type: blob.type || 'image/png' })
          )
        } catch (err) {
          console.warn('历史消息图片回填失败', image.name, err)
          return null
        }
      })
    )
    return files.filter((file): file is File => file !== null)
  }

  // 回填输入框：正文去掉附件清单（发送时会按当前附件重新生成），图片注入待发送附件区渲染原图
  const fillComposer = async (text: string, images?: ChatImageMeta[]): Promise<void> => {
    const { body } = parseChatMessageAttachments(text)
    setInput(body)
    const files = await loadMessageImageFiles(images)
    if (files.length > 0) {
      setDraftFiles(() => files)
      setInjectedFiles((prev) => ({ token: (prev?.token ?? 0) + 1, files }))
    }
    inputRef.current?.focus()
  }

  // 编辑用户消息：回填原文与图片并记录目标消息 id 与编辑态，发送时再确认截断范围
  const handleEditMessage = (text: string, messageId: string, images?: ChatImageMeta[]): void => {
    setEditingMessageId(messageId)
    void fillComposer(text, images)
  }

  // A2UI 界面交互：把用户填写/选择的内容拼成一条用户发言发给模型
  const handleA2uiAction = (action: A2uiActionPayload): void => {
    if (chatThinking) return
    const text = formatA2uiActionMessage(action)
    if (!text.trim()) return
    setEditingMessageId(null)
    // 界面操作直接作为内部消息回传给模型，不在聊天区显示用户气泡
    void sendConversation(text, true)
  }

  const handleQuickStart = (text: string): void => {
    if (chatThinking || compacting) return
    setEditingMessageId(null)
    void sendConversation(text)
  }

  // 输入框底部提示：压缩中 > 本地校验 > 旁路错误 > 命令态提示 > 排队提示 > 默认发送快捷键
  const composerHint = ((): string => {
    if (compacting) return '正在压缩上下文，不可中断…'
    if (btwNotice) return btwNotice
    if (btwError) return btwError
    if (input.startsWith('/btw ')) return '旁路提问：输入问题后按 Enter 发送'
    if (input.startsWith('/compact')) return '按 Enter 立即执行上下文压缩'
    if (chatThinking) {
      return conversationQueue.length >= 3
        ? '排队已满（3/3）：等待当前回复或先删除排队消息'
        : `AI 回复中：按 Enter 发送会加入排队（${conversationQueue.length}/3）`
    }
    return 'Enter 发送 · Shift+Enter 换行'
  })()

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
  // 新会话创建前后还没有写入章节字段时，用首条有效用户发言作为标题兜底
  const firstUserTitle = useMemo(() => {
    const firstUser = messages.find(
      (m) =>
        m.role === 'user' &&
        m.kind === 'text' &&
        m.text.trim() !== '' &&
        m.text !== '我来看看…'
    )
    if (!firstUser) return ''
    return parseChatMessageAttachments(firstUser.text).body.replace(/\s+/g, ' ').trim().slice(0, 60)
  }, [messages])
  // 会话标题优先用已加载会话的学科章节，新会话用首条用户发言，均无数据时回退默认文案
  const sessionTitle = chapterInput || firstUserTitle || '同步教辅'
  // 默认会话页：无会话、无消息且未在生成中，展示居中的引导首页
  const isDefaultPage = !sessionId && messages.length === 0 && !chatThinking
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

  return (
    <div className="flex min-h-0 flex-1">
      {/* 对话区：消息列表 + 底部输入框 */}
      <section ref={chatSectionRef} className="relative flex min-w-0 flex-1 flex-col bg-background">
        {/* 顶部标题栏：默认会话页只保留左上角侧栏按钮，其余状态显示会话标题 */}
        {isDefaultPage ? (
          <header
            className={cn(
              'flex h-12 shrink-0 items-center justify-between px-4 pr-36 [-webkit-app-region:drag]',
              !sidebarOpen && 'pl-20'
            )}
          >
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground"
              aria-label="收起或展开左边栏"
              title="收起/展开左边栏"
              onClick={onToggleSidebar}
            >
              <PanelLeft />
            </Button>
          </header>
        ) : (
          <header
            className={cn(
              'flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4 pr-36 [-webkit-app-region:drag]',
              !sidebarOpen && 'pl-20'
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Button
                variant="ghost"
                size="icon-sm"
                className="-ml-1.5 text-muted-foreground hover:text-foreground"
                aria-label="收起或展开左边栏"
                title="收起/展开左边栏"
                onClick={onToggleSidebar}
              >
                <PanelLeft />
              </Button>
              <span className="truncate text-[13px] font-semibold text-foreground">
                {sessionTitle}
              </span>
            </div>
          </header>
        )}

        {/* 右上角旁路问答弹窗：绝对定位浮层，不占用消息流与输入框布局 */}
        <BtwPanel />

        <div className="relative min-h-0 flex-1">
          {isDefaultPage ? (
            <ScrollArea className="h-full">
              {/* 默认会话页：输入框垂直居中 + 底部提示 */}
              <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-col px-6 pb-6 pt-6">
                <div className="flex flex-1 items-center justify-center">
                  <div className="w-full">
                    <ChatComposer
                      key={draftKey}
                      value={input}
                      onChange={handleInputChange}
                      onSend={(files) => void handleSend(files)}
                      onFilesChange={handleDraftFilesChange}
                      onCompact={handleCompactCommand}
                      sending={chatThinking || compacting}
                      onStop={compacting ? undefined : stopConversation}
                      placeholder=""
                      hint={composerHint}
                      hideHint
                      variant="hero"
                      queue={conversationQueue}
                      onRemoveQueued={(itemId) => void removeQueuedMessage(itemId)}
                      onClearQueue={() => void clearConversationQueue()}
                      injectedFiles={injectedFiles}
                      maxLength={CHAT_MAX_LENGTH}
                      textareaRef={inputRef}
                      sessionId={sessionId}
                      editing={Boolean(editingMessageId)}
                      onCancelEdit={handleCancelEdit}
                      onPreviewArtifact={(name) => void openArtifactByName(name)}
                    />
                    <p className="mt-3 text-center text-[11px] text-muted-foreground/70">
                      内容由 AI 生成，请核实重要信息
                    </p>
                  </div>
                </div>
              </div>
            </ScrollArea>
          ) : (
            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
              <MessageScroller>
                <ChatAutoScroll
                  tick={followTick}
                  userMessageCount={userMessageCount}
                  active={!isDefaultPage}
                />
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
                              <Button size="sm" variant="outline" onClick={() => void retryError()}>
                                重试语音
                              </Button>
                            )}
                            {errorCode === 'NOT_CONFIGURED' && (
                              <Button size="sm" variant="outline" onClick={onOpenSettings}>
                                去设置
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={clearError}>
                              关闭
                            </Button>
                          </>
                        }
                      >
                        {error}
                      </StatusBanner>
                    )}

                    {messages.length === 0 ? (
                      <MessageScrollerItem>
                        <div className="flex flex-col items-center gap-6 py-16">
                          <div className="flex flex-col items-center text-center">
                            <h2 className="text-xl font-semibold tracking-tight text-foreground">
                              开始新的对话
                            </h2>
                            <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
                              输入想学的章节或知识点，随时提问。
                            </p>
                          </div>
                          <div className="flex w-full max-w-xl flex-wrap justify-center gap-2">
                            {EXAMPLES.map((example) => (
                              <button
                                key={example}
                                type="button"
                                disabled={chatThinking}
                                onClick={() => handleQuickStart(example)}
                                className="rounded-full border border-border bg-card px-3 py-1.5 text-[13px] text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
                              >
                                {example}
                              </button>
                            ))}
                          </div>
                        </div>
                      </MessageScrollerItem>
                    ) : (
                      <>
                        {(() => {
                          // 占位消息（“我来看看…”与空文本）只在等待期间由加载提示承担；带思考过程的消息即使正文为空也要展示
                          const isVisibleMessage = (m: (typeof messages)[number]): boolean =>
                            m.kind === 'compact' ||
                            (m.kind !== 'artifact' &&
                              ((m.text.trim() !== '' && m.text !== '我来看看…') ||
                                (m.trace?.length ?? 0) > 0))
                          const visibleMessages = messages.filter(isVisibleMessage)
                          // 只有最新一条 AI 回复显示重试按钮，历史回复不显示：
                          // 必须是可见消息的最后一条，且当前没有正在进行的生成（生成中的回复还没进入 messages）
                          const lastVisible = visibleMessages[visibleMessages.length - 1]
                          const lastAssistantId =
                            !chatThinking && lastVisible?.role === 'assistant'
                              ? lastVisible.id
                              : undefined
                          const artifactsById = new Map(sessionArtifacts.map((art) => [art.id, art]))
                          // 产物卡片固定跟在它所在那一轮（同一条用户消息之后）的最后一条 AI 回复后面，不受后续新消息影响
                          const artifactsAfter = new Map<string, ArtifactDTO[]>()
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
                            const list = artifactsAfter.get(anchorId) ?? []
                            list.push(art)
                            artifactsAfter.set(anchorId, list)
                            placed.add(art.id)
                          })
                          // 没有对应产物消息的产物（手动添加到会话的）统一放在消息流末尾
                          const trailingArtifacts = sessionArtifacts.filter(
                            (art) => !placed.has(art.id)
                          )
                          // 产物卡片本体（不带滚动项包裹）：和本轮回复的操作行一起放进同一个滚动项
                          const renderArtifactCardBody = (art: ArtifactDTO): ReactElement => (
                            <Message key={`artifact-${art.id}`}>
                              <MessageContent>
                                <ArtifactCard
                                  artifact={art}
                                  open={previewArtifactId === art.id}
                                  onOpen={() =>
                                    setPreviewArtifactId((current) =>
                                      current === art.id ? null : art.id
                                    )
                                  }
                                />
                              </MessageContent>
                            </Message>
                          )
                          return (
                            <>
                              {visibleMessages.map((message, index) => {
                                // 重试：找到该 AI 回复之前最近的一条用户消息并重新发送
                                const previousUserText =
                                  message.role === 'assistant'
                                    ? [...visibleMessages.slice(0, index)]
                                        .reverse()
                                        .find(
                                          (item) =>
                                            item.role === 'user' &&
                                            item.kind === 'text' &&
                                            item.text.trim() !== '' &&
                                            item.text !== '我来看看…'
                                        )?.text
                                    : undefined
                                const turnArtifacts = artifactsAfter.get(message.id) ?? []
                                // 重试仅对可见消息列表中最后一条 AI 回复开放
                                const retryAction =
                                  message.role === 'assistant' &&
                                  message.id === lastAssistantId &&
                                  previousUserText
                                    ? () => handleRetryReply(message.id, previousUserText)
                                    : undefined
                                // 本轮带产物时：操作行（时间/复制/朗读/赞踩/重试）延后到产物卡片下方渲染
                                const deferActions =
                                  message.role === 'assistant' && turnArtifacts.length > 0
                                return (
                                  <Fragment key={message.id}>
                                    <MessageScrollerItem
                                      messageId={message.id}
                                      scrollAnchor={message.role === 'user'}
                                    >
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
                                        onPreviewArtifact={(name) => void openArtifactByName(name)}
                                        actionsBusy={chatThinking}
                                        onEdit={
                                          message.role === 'user' && message.kind === 'text'
                                            ? handleEditMessage
                                            : undefined
                                        }
                                        onRetry={retryAction}
                                        onA2uiAction={
                                          message.role === 'assistant'
                                            ? handleA2uiAction
                                            : undefined
                                        }
                                        speakPhase={
                                          chatSpeech?.messageId === message.id
                                            ? chatSpeech.phase
                                            : null
                                        }
                                        onSpeak={
                                          message.role === 'assistant'
                                            ? () => void speakChatMessage(message.id, message.text)
                                            : undefined
                                        }
                                        deferActions={deferActions}
                                      />
                                    </MessageScrollerItem>
                                    {turnArtifacts.map((art) => (
                                      <MessageScrollerItem
                                        key={`artifact-${art.id}`}
                                        messageId={`artifact-${art.id}`}
                                      >
                                        {renderArtifactCardBody(art)}
                                      </MessageScrollerItem>
                                    ))}
                                    {deferActions && (
                                      <MessageScrollerItem>
                                        <ChatMessageActions
                                          messageId={message.id}
                                          text={message.text}
                                          createdAt={message.createdAt}
                                          speakPhase={
                                            chatSpeech?.messageId === message.id
                                              ? chatSpeech.phase
                                              : null
                                          }
                                          onSpeak={() =>
                                            void speakChatMessage(message.id, message.text)
                                          }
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
                                <MessageScrollerItem
                                  key={`artifact-${art.id}`}
                                  messageId={`artifact-${art.id}`}
                                >
                                  {renderArtifactCardBody(art)}
                                </MessageScrollerItem>
                              ))}
                              {/* 压缩进行中：先在对话区展示 /compact 气泡与压缩动画卡片，完成后由数据库记录接管 */}
                              {compacting && (
                                <>
                                  <MessageScrollerItem
                                    messageId="compact-pending-user"
                                    scrollAnchor
                                  >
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
                                        compactingInfo?.contextTokens ??
                                        tokenUsage?.context_tokens ??
                                        null
                                      }
                                      contextWindow={
                                        compactingInfo?.contextWindow ?? tokenUsage?.context_window
                                      }
                                    />
                                  </MessageScrollerItem>
                                </>
                              )}
                            </>
                          )
                        })()}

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
                      </>
                    )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
                {/* 左侧悬浮的会话产物目录：列出当前会话中所有保存的产物，点击跳到对话流里对应的产物卡片 */}
                {chatWidth >= 824 && (
                  <ArtifactToc items={sessionArtifacts} activeId={previewArtifactId} />
                )}
                {/* 右侧悬浮的用户发言目录：只有对话区两侧留出空白（正文居中 760px 之外）才显示，避免刻度压到右对齐的用户消息气泡 */}
                {chatWidth >= 824 && <UserMessageToc items={userTocItems} />}
              </MessageScroller>
            </MessageScrollerProvider>
          )}
        </div>

        {/* 底部输入区：默认会话页的输入框在引导区内，这里只在对话状态显示 */}
        {!isDefaultPage && (
          <div className="shrink-0 px-6 pb-4 pt-2">
            <ChatComposer
              key={draftKey}
              value={input}
              onChange={handleInputChange}
              onSend={(files) => void handleSend(files)}
              onFilesChange={handleDraftFilesChange}
              onCompact={handleCompactCommand}
              sending={chatThinking || compacting}
              onStop={compacting ? undefined : stopConversation}
              placeholder=""
              hint={composerHint}
              queue={conversationQueue}
              onRemoveQueued={(itemId) => void removeQueuedMessage(itemId)}
              onClearQueue={() => void clearConversationQueue()}
              maxLength={CHAT_MAX_LENGTH}
              textareaRef={inputRef}
              sessionId={sessionId}
              tokenUsage={tokenUsage}
              editing={Boolean(editingMessageId)}
              onCancelEdit={handleCancelEdit}
              injectedFiles={injectedFiles}
              onPreviewArtifact={(name) => void openArtifactByName(name)}
            />
            <p className="mt-1 text-center text-[11px] text-muted-foreground/70">
              内容由 AI 生成，请核实重要信息
            </p>
          </div>
        )}
      </section>

      {/* 对话区与右侧预览之间的拖动条：拖动改变预览面板宽度 */}
      {previewArtifact && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整产物预览宽度"
          title="拖动调整产物预览宽度"
          onMouseDown={beginResizePreview}
          className="group relative w-[5px] shrink-0 cursor-col-resize"
        >
          <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors group-hover:bg-muted-foreground/40 group-active:bg-muted-foreground/60" />
        </div>
      )}

      {/* 产物在当前页面内右侧预览，替代跳转资料库 */}
      {previewArtifact && (
        <ArtifactPreviewPanel
          artifacts={previewPanelArtifacts}
          activeId={previewArtifact.id}
          onActiveChange={setPreviewArtifactId}
          onClose={() => {
            setPreviewArtifactId(null)
            setExternalPreviewArtifact(null)
          }}
          width={previewWidth || undefined}
          className={
            previewWidth ? 'shrink-0' : 'w-[min(720px,46%)] min-w-[360px] shrink-0'
          }
        />
      )}

      <ConfirmDialog
        open={confirmEditOpen}
        onOpenChange={setConfirmEditOpen}
        destructive
        title="编辑并重新发送"
        description="发送后将删除该条消息及其后的全部对话记录，且无法恢复。"
        confirmText="确认发送"
        cancelText="取消"
        onConfirm={handleConfirmEdit}
      />
    </div>
  )
}
