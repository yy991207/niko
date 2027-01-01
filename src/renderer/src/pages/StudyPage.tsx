import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react'
import { PanelLeft } from 'lucide-react'
import type { ArtifactDTO, ChatImageMeta } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { useComposerDraftStore } from '../stores/useComposerDraftStore'
import { useThemeStore } from '../stores/useThemeStore'
import { cn } from '@renderer/lib/utils'
import { useDockList } from '@renderer/lib/useDockList'
import { useIsNarrow } from '@renderer/lib/useIsNarrow'
import { Button } from '../components/ui/button'
import ConfirmDialog from '../components/common/ConfirmDialog'
import ChatComposer from '../components/chat/ChatComposer'
import BtwPanel from '../components/chat/BtwPanel'
import ChatMessageList from '../components/chat/ChatMessageList'
import ArtifactPreviewPanel from '../components/artifacts/ArtifactPreviewPanel'
import { formatA2uiActionMessage, type A2uiActionPayload } from '@renderer/utils/a2ui'
import {
  getLibraryAttachment,
  getLocalFilePath,
  isImageFile,
  normalizeAttachmentFile,
  parseChatMessageAttachments,
  prepareChatAttachments,
  prepareChatImages,
  type ChatAttachmentPayload,
} from '@renderer/utils/chatAttachments'
import {
  buildAttachmentManifest,
  formatSizeLabel,
  type AttachmentManifestItem,
} from '@shared/utils/attachmentManifest'
import { loadChatImage } from '@renderer/utils/chatImageCache'
import type { ChatImage } from '@shared/schemas/event.schema'

interface Props {
  onOpenSettings: () => void
  onToggleSidebar: () => void
  // 左侧栏是否展开：收起后左上角需要给 macOS 红黄绿控制按钮留出空间
  sidebarOpen: boolean
}

const CHAT_MAX_LENGTH = 10000

// 产物在附件清单里展示的文件名：优先取 SQLite 虚拟路径最后一段
function artifactFileName(artifact: ArtifactDTO): string {
  return artifact.path?.split('/').pop() || `${artifact.title || '未命名产物'}.${artifact.format}`
}

// 把历史消息里的图片按 imageId 从 sqlite 取回 data URL 并转成 File，发送时复用上传图片的同一套流程
// 提到模块顶层：不依赖组件状态，便于在 useCallback 回调里直接引用而无需列入依赖
async function loadMessageImageFiles(images?: ChatImageMeta[]): Promise<File[]> {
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

export default function StudyPage({
  onOpenSettings,
  onToggleSidebar,
  sidebarOpen,
}: Props): ReactElement {
  const isNarrow = useIsNarrow()
  const sessionId = useLessonStore((s) => s.sessionId)
  const workspaceId = useLessonStore((s) => s.workspaceId)
  const selectWorkspace = useLessonStore((s) => s.selectWorkspace)
  const chapterInput = useLessonStore((s) => s.chapterInput)
  const sessionArtifacts = useLessonStore((s) => s.sessionArtifacts)
  const messages = useLessonStore((s) => s.messages)
  const error = useLessonStore((s) => s.error)
  const errorCode = useLessonStore((s) => s.errorCode)
  const restoreActiveSession = useLessonStore((s) => s.restoreActiveSession)
  // 推荐提问胶囊为横向排列，走全局 Dock 开关并只放大指针所在的胶囊
  const suggestionDock = useDockList({
    max: 1.04,
    sigmaRow: 1.2,
    axis: 'x',
    mode: 'single',
  })
  // 推荐提问来自设置页「外观 -> 主页面」配置，过滤空行后展示
  const recommendedQuestions = useThemeStore((s) => s.recommendedQuestions)
  const suggestedQuestions = recommendedQuestions
    .map((question) => question.trim())
    .filter(Boolean)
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
  const tokenUsage = useLessonStore((s) => s.tokenUsage)
  const autoRetry = useLessonStore((s) => s.autoRetry)
  const refreshSessionUsage = useLessonStore((s) => s.refreshSessionUsage)
  const chatSpeech = useLessonStore((s) => s.chatSpeech)
  const speakChatMessage = useLessonStore((s) => s.speakChatMessage)
  const btwError = useLessonStore((s) => s.btwError)
  const btwPending = useLessonStore((s) => s.btwMessages.some((item) => item.status === 'pending'))
  const sendBtw = useLessonStore((s) => s.sendBtw)

  // 当前会话草稿（含未发送文字与图片/文件附件）按会话 id 隔离存在全局草稿 store：
  // 切到资料库/设置等整页后输入框卸载重建仍能恢复，后续新增全屏页面也不会丢；新会话使用 '__new__' 草稿 key
  const draftKey = sessionId ?? '__new__'
  const drafts = useComposerDraftStore((s) => s.drafts)
  const draft = drafts[draftKey] ?? { text: '', files: [] }
  const input = draft.text
  // 草稿写入口用 useCallback 固定引用，保证依赖它们的消息区回调（编辑回填）在打字时不失效
  const setInput = useCallback(
    (value: string): void => {
      useComposerDraftStore.getState().setDraftText(draftKey, value)
    },
    [draftKey]
  )
  const setDraftFiles = useCallback(
    (updater: (files: File[]) => File[]): void => {
      const current = useComposerDraftStore.getState().drafts[draftKey]?.files ?? []
      const nextFiles = updater(current)
      if (nextFiles === current) return
      useComposerDraftStore.getState().setDraftFiles(draftKey, nextFiles)
    },
    [draftKey]
  )
  // 待发送附件注入：记录来源 draftKey 与自增 token，只对所属会话生效，避免切换会话时旧附件注入到新会话
  const [injectedFiles, setInjectedFiles] = useState<{
    draftKey: string
    token: number
    files: File[]
  } | null>(null)
  const injectionTokenRef = useRef(0)
  // 点击加号选择本地文件/资料库附件时，同步写入当前会话草稿，切走再切回仍保留
  const handleDraftFilesChange = (files: File[]): void => {
    setDraftFiles(() => files)
  }

  // 切换会话时按目标会话草稿恢复附件：草稿 key 变化时把存储的 File[] 注入输入框，避免串台
  useEffect(() => {
    injectionTokenRef.current += 1
    setInjectedFiles({ draftKey, token: injectionTokenRef.current, files: draft.files })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey])

  // 发送成功后清空当前会话草稿（文字与附件），避免已发送附件残留在输入框
  const clearDraftAfterSend = (): void => {
    useComposerDraftStore.getState().clearDraft(draftKey)
    injectionTokenRef.current += 1
    setInjectedFiles({ draftKey, token: injectionTokenRef.current, files: [] })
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

  // 设置页修改压缩开关/阈值后刷新当前会话用量，让底部 (auto) 标记与设置面板保持一致
  useEffect(() => {
    const onConfigUpdated = (): void => {
      void refreshSessionUsage()
    }
    window.addEventListener('tutor:model-config-updated', onConfigUpdated)
    return () => window.removeEventListener('tutor:model-config-updated', onConfigUpdated)
  }, [refreshSessionUsage])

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
  // 用 useCallback 稳定引用（仅随产物列表变化），避免打字时让消息区 memo 失效
  const openArtifactByName = useCallback(
    async (fileName: string): Promise<void> => {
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
    },
    [sessionArtifacts, libraryArtifacts]
  )
  // 消息区预览入口：包一层稳定引用，父组件重渲染时不产生新箭头函数
  const handlePreviewArtifact = useCallback(
    (fileName: string): void => {
      void openArtifactByName(fileName)
    },
    [openArtifactByName]
  )
  // 点击本地附件：交给主进程用系统默认程序打开
  const handleOpenLocalFile = useCallback((path: string): void => {
    void window.tutorApi.openLocalFile(path).then((res) => {
      if (!res.success) console.warn('打开本地文件失败', res.error)
    })
  }, [])
  // 点击产物卡片切换右侧预览（打开/收起），只依赖稳定的 setState
  const handleToggleArtifactPreview = useCallback((artifactId: string): void => {
    setPreviewArtifactId((current) => (current === artifactId ? null : artifactId))
  }, [])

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

  // 切换会话/重新挂载后退出编辑态并聚焦输入框（消息滚动跟随由 MessageScroller 处理）；草稿由 draftKey 自动切换
  useEffect(() => {
    setEditingMessageId(null)
    setConfirmEditOpen(false)
    pendingEditRef.current = null
    setPreviewArtifactId(null)
    setExternalPreviewArtifact(null)
    setBtwNotice(null)
    const el = inputRef.current
    if (!el) return
    el.focus()
    // 恢复草稿后光标落到文本末尾，避免从设置/资料库返回时停在开头
    const end = el.value.length
    el.setSelectionRange(end, end)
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

  // 点击推荐提问：清空当前草稿并直接把问题作为新会话的首条消息发送
  const handleSuggestedQuestion = (question: string): void => {
    if (chatThinking) return
    clearDraftAfterSend()
    void sendPromptText(question)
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
      // 图片走内联 base64；非图片附件路径直传，由模型按清单里的路径读取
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
    // 乐观消息末尾的清单与主进程格式一致：只列出确有路径的附件
    const manifestItems: AttachmentManifestItem[] = []
    for (const file of files) {
      const libraryRef = getLibraryAttachment(file)
      if (libraryRef) {
        manifestItems.push({
          name: file.name,
          path: libraryRef.path,
          sizeLabel: formatSizeLabel(file.size),
          isLibrary: true,
        })
        continue
      }
      const localPath = getLocalFilePath(file) || window.tutorApi.getFilePathForFile(file)
      if (localPath) {
        manifestItems.push({
          name: file.name,
          path: localPath,
          sizeLabel: formatSizeLabel(file.size),
          isLibrary: false,
        })
      }
    }
    const attachmentText = manifestItems.length
      ? buildAttachmentManifest(manifestItems)
      : ''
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
  const handleRetryReply = useCallback(
    (assistantMessageId: string, promptText: string): void => {
      if (chatThinking) return
      setEditingMessageId(null)
      void regenerateReply(assistantMessageId, promptText)
    },
    [chatThinking, regenerateReply]
  )

  // 回填输入框：正文去掉附件清单（发送时会按当前附件重新生成），图片注入待发送附件区渲染原图
  const fillComposer = useCallback(
    async (text: string, images?: ChatImageMeta[]): Promise<void> => {
      const { body } = parseChatMessageAttachments(text)
      setInput(body)
      const files = await loadMessageImageFiles(images)
      if (files.length > 0) {
        setDraftFiles(() => files)
        injectionTokenRef.current += 1
        setInjectedFiles({ draftKey, token: injectionTokenRef.current, files })
      }
      inputRef.current?.focus()
    },
    [setInput, setDraftFiles, draftKey]
  )

  // 编辑用户消息：回填原文与图片并记录目标消息 id 与编辑态，发送时再确认截断范围
  const handleEditMessage = useCallback(
    (text: string, messageId: string, images?: ChatImageMeta[]): void => {
      setEditingMessageId(messageId)
      void fillComposer(text, images)
    },
    [fillComposer]
  )

  // A2UI 界面交互：把用户填写/选择的内容拼成一条用户发言发给模型
  const handleA2uiAction = useCallback(
    (action: A2uiActionPayload): void => {
      if (chatThinking) return
      const text = formatA2uiActionMessage(action)
      if (!text.trim()) return
      setEditingMessageId(null)
      // 界面操作直接作为内部消息回传给模型，不在聊天区显示用户气泡
      void sendConversation(text, true)
    },
    [chatThinking, sendConversation]
  )

  // 分支：以该条 AI 回复为界复制历史创建新会话，并切到新会话（生成中禁用）
  const handleBranchMessage = useCallback(
    (messageId: string): void => {
      const sourceId = useLessonStore.getState().sessionId
      if (!sourceId || chatThinking) return
      void (async () => {
        try {
          const result = await window.tutorApi.branchSession(sourceId, messageId)
          await useLessonStore.getState().loadSessions()
          await useLessonStore.getState().loadSession(result.sessionId)
        } catch (err) {
          console.warn('会话分支失败', err)
        }
      })()
    },
    [chatThinking]
  )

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
    return 'AI 生成内容仅供参考'
  })()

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
  const sessionTitle = chapterInput || firstUserTitle || '新会话'
  // 默认会话页：无会话、无消息且未在生成中，展示居中的引导首页
  const isDefaultPage = !sessionId && messages.length === 0 && !chatThinking
  // 只把属于当前 draftKey 的注入交给输入框：ChatComposer 重挂载首帧拿不到切会话前的旧附件
  const activeInjectedFiles =
    injectedFiles && injectedFiles.draftKey === draftKey ? injectedFiles : null

  return (
    <div className="flex min-h-0 flex-1">
      {/* 对话区：消息列表 + 底部输入框 */}
      <section
        ref={chatSectionRef}
        className="app-content-panel relative flex min-w-0 flex-1 flex-col bg-background"
      >
        {/* 顶部标题栏：默认会话页只保留左上角侧栏按钮，其余状态显示会话标题 */}
        {isDefaultPage ? (
          <header
            className={cn(
              'flex h-12 shrink-0 items-center justify-between px-4 pr-36 transition-[padding] duration-200 ease-out [-webkit-app-region:drag]',
              !sidebarOpen && 'pl-20'
            )}
          >
            {!sidebarOpen && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-foreground"
                aria-label="展开左边栏"
                title="展开左边栏"
                onClick={onToggleSidebar}
              >
                <PanelLeft />
              </Button>
            )}
          </header>
        ) : (
          <header
            className={cn(
              'flex h-12 shrink-0 items-center justify-between gap-2 px-4 pr-36 transition-[padding] duration-200 ease-out [-webkit-app-region:drag]',
              !sidebarOpen && 'pl-20'
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              {!sidebarOpen && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="-ml-1.5 text-muted-foreground hover:text-foreground"
                  aria-label="展开左边栏"
                  title="展开左边栏"
                  onClick={onToggleSidebar}
                >
                  <PanelLeft />
                </Button>
              )}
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
            // 默认会话页：仅保留问候语居中，引导问句与推荐胶囊一起放在输入框上方
            <div className="flex h-full items-center justify-center px-6">
              <p className="text-center text-[13px] leading-5 text-muted-foreground">
                嗨，我是 niko。
              </p>
            </div>
          ) : (
            <ChatMessageList
              messages={messages}
              chatThinking={chatThinking}
              compacting={compacting}
              compactingMessage={compactingMessage}
              compactingInfo={compactingInfo}
              tokenUsage={tokenUsage}
              autoRetry={autoRetry}
              sessionArtifacts={sessionArtifacts}
              chatSpeech={chatSpeech}
              error={error}
              errorCode={errorCode}
              previewArtifactId={previewArtifactId}
              previewableAttachmentNames={previewableAttachmentNames}
              chatWidth={chatWidth}
              onRetryError={retryError}
              onOpenSettings={onOpenSettings}
              onClearError={clearError}
              onPreviewArtifact={handlePreviewArtifact}
              onOpenLocalFile={handleOpenLocalFile}
              onToggleArtifactPreview={handleToggleArtifactPreview}
              onEditMessage={handleEditMessage}
              onRetryReply={handleRetryReply}
              onBranchMessage={handleBranchMessage}
              onA2uiAction={handleA2uiAction}
              onSpeakMessage={speakChatMessage}
            />
          )}
        </div>

        {/* 底部输入区：新会话页在输入框上方展示推荐提问胶囊 */}
        <div className="shrink-0 px-6 pb-4 pt-2 max-md:px-3 max-md:pb-3">
          <div className="mx-auto w-full max-w-[760px]">
            {isDefaultPage && (
              <div className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                <span className="shrink-0 px-0.5 text-[13px] leading-5 text-muted-foreground">
                  今天想从哪儿开始？
                </span>
                {suggestedQuestions.length > 0 && (
                  <div
                    ref={suggestionDock.listRef}
                    {...suggestionDock.containerHandlers}
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    {suggestedQuestions.map((question, index) => (
                      <button
                        key={`${index}-${question}`}
                        ref={suggestionDock.registerItem(index)}
                        type="button"
                        disabled={chatThinking}
                        onClick={() => handleSuggestedQuestion(question)}
                        style={suggestionDock.itemStyle(index)}
                        title={question}
                        className="inline-flex max-w-full items-center rounded-full bg-muted/40 px-3 py-1.5 text-[12.5px] leading-4 text-muted-foreground transition-[transform,background-color,color] duration-100 ease-out will-change-transform hover:bg-accent/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
                      >
                        <span className="min-w-0 truncate">{question}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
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
              hintCentered={isDefaultPage}
              queue={conversationQueue}
              onRemoveQueued={(itemId) => void removeQueuedMessage(itemId)}
              onClearQueue={() => void clearConversationQueue()}
              injectedFiles={activeInjectedFiles}
              maxLength={CHAT_MAX_LENGTH}
              textareaRef={inputRef}
              sessionId={sessionId}
              workspaceId={workspaceId}
              onSelectWorkspace={selectWorkspace}
              tokenUsage={tokenUsage}
              editing={Boolean(editingMessageId)}
              onCancelEdit={handleCancelEdit}
              onPreviewArtifact={handlePreviewArtifact}
              onOpenLocalFile={handleOpenLocalFile}
            />
          </div>
        </div>
      </section>

      {/* 对话区与右侧预览之间的拖动条：窄屏覆盖预览不并排，不显示拖动条 */}
      {previewArtifact && !isNarrow && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整产物预览宽度"
          title="拖动调整产物预览宽度"
          onMouseDown={beginResizePreview}
          className="group relative w-[5px] shrink-0 cursor-col-resize"
        >
          <div className="app-panel-divider absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors group-hover:bg-muted-foreground/40 group-active:bg-muted-foreground/60" />
        </div>
      )}

      {/* 产物在当前页面内预览：宽屏右侧并排，窄屏改为全屏覆盖层 */}
      {previewArtifact && (
        <ArtifactPreviewPanel
          artifacts={previewPanelArtifacts}
          activeId={previewArtifact.id}
          onActiveChange={setPreviewArtifactId}
          onClose={() => {
            setPreviewArtifactId(null)
            setExternalPreviewArtifact(null)
          }}
          overlay={isNarrow}
          width={isNarrow ? undefined : previewWidth || undefined}
          className={
            isNarrow
              ? undefined
              : previewWidth
                ? 'shrink-0'
                : 'w-[min(720px,46%)] min-w-[360px] shrink-0'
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
