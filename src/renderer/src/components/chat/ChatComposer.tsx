import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { ArrowUp, Check, Library, Maximize2, Minimize2, Paperclip, Plus, Shrink, Square, Trash2 } from 'lucide-react'
import type { ArtifactDTO } from '@shared/schemas/ipc'
import { cn } from '@renderer/lib/utils'
import { Button } from '../ui/button'
import ConfirmDialog from '../common/ConfirmDialog'
import { AttachmentGroup } from '../ui/attachment'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '../ui/input-group'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import ArtifactFormatIcon from '../artifacts/ArtifactFormatIcon'
import ChatModelMenu from './ChatModelMenu'
import ChatWorkspaceMenu from './ChatWorkspaceMenu'
import ComposerAttachment from './ComposerAttachment'
import ImageLightbox from './ImageLightbox'
import {
  getLibraryAttachment,
  getLocalFilePath,
  markLibraryAttachment,
  normalizeAttachmentFile,
} from '@renderer/utils/chatAttachments'
import type { QueueMessage, SessionTokenUsage } from '@shared/schemas/agent.schema'

interface Props {
  value: string
  onChange: (value: string) => void
  // 提交时把待发送附件一并交给父组件处理
  onSend: (files: File[]) => void | Promise<void>
  // 待发送附件变化（选择、移除、清空）时同步给父组件做按会话草稿持久化
  onFilesChange?: (files: File[]) => void
  // /compact 命令：立即执行上下文压缩，不走聊天气泡发送链路
  onCompact?: () => void
  sending?: boolean
  // 等待 AI 回复时点击停止按钮的回调；不传则保持原来的禁用加载态
  onStop?: () => void
  streaming?: boolean
  placeholder: string
  hint?: string
  maxLength?: number
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>
  // 当前聊天会话 id：模型选择器按会话记住选中的模型；没有会话时只改全局当前模型
  sessionId?: string | null
  // 当前对话绑定的工作空间 id（空串为不在项目中工作）与切换回调
  workspaceId?: string
  onSelectWorkspace?: (workspaceId: string) => void | Promise<void>
  // 当前会话 token 用量统计：在底部提示行右侧展示，空表示暂无用量
  tokenUsage?: SessionTokenUsage | null
  // 输入框形态：hero 用于默认会话页（更高的输入区）
  variant?: 'default' | 'hero'
  // 是否隐藏底部提示文字（默认会话页只保留操作按钮）
  hideHint?: boolean
  // 提示文字是否居中（新会话页单独居中显示）
  hintCentered?: boolean
  // 编辑历史消息态：提示发送会截断后续对话，并提供取消入口
  editing?: boolean
  onCancelEdit?: () => void
  // 回复进行中的排队发言列表（最多 3 条）：展示在输入框上方，可单条删除或清空
  queue?: QueueMessage[]
  onRemoveQueued?: (itemId: string) => void
  onClearQueue?: () => void
  // 父组件注入的待发送附件（复制/编辑历史带图消息时从 sqlite 取回的原图）：token 变化时追加到待发送列表
  injectedFiles?: { token: number; files: File[] } | null
  // 点击资料库待发送文档附件时，在右侧预览该文档
  onPreviewArtifact?: (fileName: string) => void
  // 点击本地待发送文档附件时，用系统默认程序打开
  onOpenLocalFile?: (path: string) => void
}

const DEFAULT_MAX_LENGTH = 10000
const MAX_FILES = 5
// 单个会话允许排队发言的最大条数（与服务端保持一致）
const MAX_QUEUE_SIZE = 3

// 斜杠命令菜单：旁路提问与手动上下文压缩
const SLASH_COMMANDS = [
  { name: '/btw', description: '旁路提问：就当前会话问一个临时问题，不影响主对话' },
  { name: '/compact', description: '立即执行上下文压缩：进行中的回复会先停止，压缩期间不可中断' },
]

// 按 Pi footer 习惯把 token 数格式化为 2.5M / 561k 这类紧凑文本
function formatTokenCount(count: number): string {
  if (count < 1000) return String(count)
  if (count < 10000) return `${(count / 1000).toFixed(1)}k`
  if (count < 1000000) return `${Math.round(count / 1000)}k`
  if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`
  return `${Math.round(count / 1000000)}M`
}

// 组装底部用量行：累计输入/输出/缓存 + 最近一次缓存命中率 + 上下文占用百分比
function buildTokenUsageView(tokenUsage: SessionTokenUsage): {
  prefix: string
  context: string
  contextTone: string
  compactThreshold: number | null
  tooltip: string
} {
  const parts: string[] = []
  if (tokenUsage.input_tokens > 0) parts.push(`↑${formatTokenCount(tokenUsage.input_tokens)}`)
  if (tokenUsage.output_tokens > 0) parts.push(`↓${formatTokenCount(tokenUsage.output_tokens)}`)
  if (tokenUsage.cache_read_tokens > 0) {
    parts.push(`R${formatTokenCount(tokenUsage.cache_read_tokens)}`)
  }
  if (tokenUsage.cache_write_tokens > 0) {
    parts.push(`W${formatTokenCount(tokenUsage.cache_write_tokens)}`)
  }
  if (
    (tokenUsage.cache_read_tokens > 0 || tokenUsage.cache_write_tokens > 0) &&
    tokenUsage.cache_hit_rate !== null
  ) {
    parts.push(`CH${tokenUsage.cache_hit_rate.toFixed(1)}%`)
  }
  let context = ''
  if (tokenUsage.context_window > 0) {
    const percent =
      tokenUsage.context_percent !== null ? `${tokenUsage.context_percent.toFixed(1)}%` : '?'
    context = `${percent}/${formatTokenCount(tokenUsage.context_window)}`
  }
  const contextPercent = tokenUsage.context_percent ?? 0
  const contextTone =
    contextPercent > 90
      ? 'text-destructive'
      : contextPercent > 70
        ? 'text-amber-600'
        : 'text-muted-foreground'
  const tooltipParts = [
    `输入 ${tokenUsage.input_tokens.toLocaleString()}`,
    `输出 ${tokenUsage.output_tokens.toLocaleString()}`,
    `缓存读取 ${tokenUsage.cache_read_tokens.toLocaleString()}`,
    `缓存写入 ${tokenUsage.cache_write_tokens.toLocaleString()}`,
    tokenUsage.cache_hit_rate !== null
      ? `缓存命中率 ${tokenUsage.cache_hit_rate.toFixed(1)}%`
      : null,
    tokenUsage.context_window > 0
      ? `上下文 ${tokenUsage.context_tokens !== null ? `${tokenUsage.context_tokens.toLocaleString()} / ${tokenUsage.context_window.toLocaleString()}` : `未知 / ${tokenUsage.context_window.toLocaleString()}`}${tokenUsage.auto_compact_threshold !== null ? `（自动压缩阈值 ${tokenUsage.auto_compact_threshold}%）` : ''}`
      : null,
  ]
  return {
    prefix: parts.join(' '),
    context,
    contextTone,
    compactThreshold: tokenUsage.auto_compact_threshold,
    tooltip: tooltipParts.filter(Boolean).join(' · '),
  }
}

// 输入框高度按行数控制：text-sm + leading-6 行高 24px，p-3 上下内边距合计 24px
const LINE_HEIGHT = 24
const VERTICAL_PADDING = 24
// 默认展示两行，内容超出两行自动展开到四行，点击右上角放大按钮后展示十行
const COLLAPSED_ROWS = 2
const AUTO_ROWS = 4
const EXPANDED_ROWS = 10
const heightForRows = (rows: number): number => rows * LINE_HEIGHT + VERTICAL_PADDING

// 剪贴板图片可能没有文件名，补一个带时间戳的默认名
function normalizePastedFile(file: File, index: number): File {
  if (file.name) return file
  const extension = file.type.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png'
  return new File([file], `粘贴图片-${Date.now()}-${index + 1}.${extension}`, {
    type: file.type,
    lastModified: file.lastModified,
  })
}

// 从剪贴板提取图片文件，兼容 Chromium 的 items 与 files 两种提供方式
function getClipboardImages(clipboard: DataTransfer): File[] {
  const images: File[] = []
  for (const item of Array.from(clipboard.items)) {
    if (item.kind !== 'file') continue
    const file = item.getAsFile()
    if (file && file.type.startsWith('image/')) images.push(file)
  }
  if (images.length === 0) {
    for (const file of Array.from(clipboard.files)) {
      if (file.type.startsWith('image/')) images.push(file)
    }
  }
  return images
}

// 仅处理从桌面/资源管理器拖入的文件，普通文本拖拽仍交给浏览器默认行为
function hasDraggedFiles(event: DragEvent): boolean {
  const types = event.dataTransfer ? Array.from(event.dataTransfer.types) : []
  return types.includes('Files')
}
// AI Elements Prompt Input 模式：InputGroup + 附件标签 + 模型/思考强度菜单 + 圆形发送键
export default function ChatComposer({
  value,
  onChange,
  onSend,
  onFilesChange,
  onCompact,
  sending = false,
  onStop,
  streaming = false,
  placeholder,
  hint = 'Enter 发送 · Shift+Enter 换行',
  maxLength = DEFAULT_MAX_LENGTH,
  textareaRef,
  sessionId = null,
  workspaceId = '',
  onSelectWorkspace,
  tokenUsage = null,
  variant = 'default',
  hideHint = false,
  hintCentered = false,
  editing = false,
  onCancelEdit,
  injectedFiles = null,
  onPreviewArtifact,
  onOpenLocalFile,
  queue = [],
  onRemoveQueued,
  onClearQueue,
}: Props): ReactElement {
  const innerRef = useRef<HTMLTextAreaElement | null>(null)
  // 高亮背景层：与输入框同排版，只渲染命令词背景色，叠在透明文字后面
  const highlightRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const dragDepthRef = useRef(0)
  const [files, setFiles] = useState<File[]>([])
  // 已同步给父组件的附件引用：null 表示尚未同步过（首次挂载空列表不回调）
  const syncedFilesRef = useRef<File[] | null>(null)
  // 已消费的注入 token：同一 token 只追加一次，避免 StrictMode/重挂载重复追加
  const lastInjectedTokenRef = useRef<number | null>(null)
  const [previewImage, setPreviewImage] = useState<{ src: string; title: string } | null>(null)
  const [fileError, setFileError] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  // 右上角放大按钮：手动展开到十行 / 收起回默认高度
  const [expanded, setExpanded] = useState(false)
  const [rows, setRows] = useState(COLLAPSED_ROWS)
  // 命令菜单当前选中项与 Esc 手动关闭状态
  const [commandIndex, setCommandIndex] = useState(0)
  const [commandClosed, setCommandClosed] = useState(false)
  // 记录当前已应用的高度，用于在测量内容高度后从旧高度平滑过渡到新高度
  const appliedHeightRef = useRef(heightForRows(COLLAPSED_ROWS))
  // 资料库产物列表：展开加号菜单时拉取，支持子菜单里单/多选后作为附件发送
  const [libraryArtifacts, setLibraryArtifacts] = useState<ArtifactDTO[]>([])
  // “资料库”子菜单开合状态：勾选后附件区高度变化会使菜单上移，短暂忽略布局位移引发的关闭
  const [libraryMenuOpen, setLibraryMenuOpen] = useState(false)
  // 排队发言删除的二次确认：单条或整条清空
  const [queueConfirm, setQueueConfirm] = useState<
    { kind: 'one'; id: string } | { kind: 'all' } | null
  >(null)
  const suppressLibraryMenuCloseRef = useRef(false)
  // 加号菜单：点击展开
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  // 当前已选中的资料库产物 id：从待发送附件里的资料库标记反推
  const selectedLibraryIds = new Set(
    files
      .map((file) => getLibraryAttachment(file)?.id)
      .filter((id): id is string => Boolean(id))
  )

  // 输入以 '/' 开头且尚未输入空白时展示命令菜单，按已输入内容过滤命令名
  const slashQuery = value.startsWith('/') && !/\s/.test(value) ? value : null
  const commandCandidates =
    slashQuery === null ? [] : SLASH_COMMANDS.filter((command) => command.name.startsWith(slashQuery))
  const showCommandMenu = commandCandidates.length > 0 && !commandClosed

  // 已生效的命令词：必须在行首且后面紧跟空白；空格被删掉后命令失效，按普通文字处理
  // 高亮只覆盖命令名本体（不含前导 /），/ 保持普通文字
  const activeCommand = /^\/(btw|compact)\s/.exec(value)

  // 输入内容变化后重置菜单选中项并重新允许展示（Esc 关闭后继续输入可再次唤起）
  useEffect(() => {
    setCommandIndex(0)
    setCommandClosed(false)
  }, [value])

  const setRefs = useCallback(
    (el: HTMLTextAreaElement | null): void => {
      innerRef.current = el
      if (textareaRef) textareaRef.current = el
    },
    [textareaRef]
  )

  // 内容或展开状态变化时重新测量高度：两行内保持两行，超过两行自动展开四行，手动放大固定十行
  // 高度过渡期间实时同步文字渲染层与实际编辑高度，避免文字/光标在动画中出现错位空白
  useLayoutEffect(() => {
    const el = innerRef.current
    if (!el) return
    const previousHeight = appliedHeightRef.current
    // 暂时关闭过渡并置为 auto 测出内容真实高度
    el.style.transition = 'none'
    el.style.height = 'auto'
    const contentHeight = el.scrollHeight
    // 还原到上一次高度并强制回流，使随后的高度变化能从旧值过渡到新值
    el.style.height = `${previousHeight}px`
    void el.offsetHeight
    el.style.transition = ''

    let nextRows = COLLAPSED_ROWS
    if (expanded) {
      nextRows = EXPANDED_ROWS
    } else if (contentHeight > heightForRows(COLLAPSED_ROWS) + 1) {
      nextRows = AUTO_ROWS
    }
    const nextHeight = heightForRows(nextRows)
    appliedHeightRef.current = nextHeight
    setRows(nextRows)
    el.style.height = `${nextHeight}px`
    el.style.overflowY = contentHeight > nextHeight ? 'auto' : 'hidden'

    let frame = 0
    const syncHighlight = (): void => {
      if (highlightRef.current && innerRef.current) {
        highlightRef.current.style.height = `${innerRef.current.getBoundingClientRect().height}px`
        highlightRef.current.scrollTop = innerRef.current.scrollTop
      }
    }
    const onTransitionEnd = (): void => {
      syncHighlight()
      el.removeEventListener('transitionend', onTransitionEnd)
    }
    // 高度过渡期间持续校正渲染层，过渡结束后同步最终高度并移除监听
    const tick = (): void => {
      syncHighlight()
      frame = requestAnimationFrame(tick)
    }
    el.addEventListener('transitionend', onTransitionEnd)
    if (previousHeight !== nextHeight) frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('transitionend', onTransitionEnd)
      syncHighlight()
    }
  }, [value, expanded])

  const toggleExpanded = (): void => {
    setExpanded((prev) => !prev)
    // 点击按钮后把焦点还给输入框，避免继续输入需要二次点击
    requestAnimationFrame(() => innerRef.current?.focus({ preventScroll: true }))
  }

  // 旁路提问（/btw）不占用主对话；/compact 立即执行压缩，回复中也可触发
  const trimmedValue = value.trim()
  const isBtwCommand = trimmedValue === '/btw' || /^\/btw\s/.test(trimmedValue)
  const isCompactCommand = trimmedValue === '/compact' || /^\/compact\s/.test(trimmedValue)
  const queueFull = queue.length >= MAX_QUEUE_SIZE
  // 回复进行中且排队未满时也允许发送（加入排队），命令类消息始终可发
  const canSend =
    (Boolean(value.trim()) || files.length > 0) &&
    (isBtwCommand || isCompactCommand || (!sending && !streaming) || (sending && !queueFull))

  const runCompact = (): void => {
    onChange('')
    setCommandClosed(true)
    setCommandIndex(0)
    setExpanded(false)
    onCompact?.()
  }

  const triggerSend = (): void => {
    if (isCompactCommand) {
      runCompact()
      return
    }
    if (!canSend) return
    const snapshot = files
    setFiles([])
    setFileError('')
    // 发送后回到默认两行高度
    setExpanded(false)
    void onSend(snapshot)
    innerRef.current?.focus()
  }

  // 确认命令：/compact 立即执行，不经过 onSend（避免读到未更新的 input 闭包）；/btw 补空格后等待用户输入问题
  const applyCommand = (commandName: string): void => {
    if (commandName === '/compact') {
      runCompact()
      return
    }
    const next = `${commandName} `
    onChange(next)
    setCommandClosed(true)
    setCommandIndex(0)
    requestAnimationFrame(() => {
      const el = innerRef.current
      if (!el) return
      el.focus({ preventScroll: true })
      el.setSelectionRange(next.length, next.length)
    })
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    // 中文输入法组合态下按键用于选词，不触发命令确认与发送
    const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
    if (showCommandMenu && !composing) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setCommandIndex(
          (prev) => (prev + step + commandCandidates.length) % commandCandidates.length
        )
        return
      }
      if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
        event.preventDefault()
        const picked = commandCandidates[Math.min(commandIndex, commandCandidates.length - 1)]
        if (picked) applyCommand(picked.name)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setCommandClosed(true)
        return
      }
    }
    if (event.key === 'Escape' && expanded) {
      event.preventDefault()
      setExpanded(false)
      return
    }
    if (event.key !== 'Enter' || event.shiftKey) return
    if (composing) return
    event.preventDefault()
    triggerSend()
  }

  // 统一添加附件：文件选择、粘贴图片、桌面拖入共用同一套数量限制
  const addFiles = useCallback(
    (incoming: File[]): void => {
      if (incoming.length === 0) return
      const accepted: File[] = []
      let error = ''
      for (const file of incoming.map(normalizeAttachmentFile)) {
        if (files.length + accepted.length >= MAX_FILES) {
          error = `最多上传 ${MAX_FILES} 个文件`
          break
        }
        accepted.push(file)
      }
      if (accepted.length > 0) setFiles((prev) => [...prev, ...accepted])
      setFileError(error)
    },
    [files.length]
  )

  // 附件变化后单独同步给父组件保存草稿：首次挂载的空列表不回调，发送清空时仍会同步
  useEffect(() => {
    if (syncedFilesRef.current === files) return
    if (syncedFilesRef.current === null && files.length === 0) {
      syncedFilesRef.current = files
      return
    }
    syncedFilesRef.current = files
    onFilesChange?.(files)
  }, [files, onFilesChange])

  // 父组件注入附件（历史消息图片回填）：与手动上传走同一套数量校验，同一 token 只消费一次
  useEffect(() => {
    if (!injectedFiles || injectedFiles.files.length === 0) return
    if (lastInjectedTokenRef.current === injectedFiles.token) return
    lastInjectedTokenRef.current = injectedFiles.token
    addFiles(injectedFiles.files)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [injectedFiles?.token])

  // 窗口级拖拽：整个窗口都接收拖入的文件，并阻止 Electron 默认打开文件的行为
  useEffect(() => {
    const handleWindowDragEnter = (event: DragEvent): void => {
      if (!hasDraggedFiles(event)) return
      event.preventDefault()
      dragDepthRef.current += 1
      setIsDragging(true)
    }
    const handleWindowDragOver = (event: DragEvent): void => {
      if (!hasDraggedFiles(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    }
    const handleWindowDragLeave = (): void => {
      if (dragDepthRef.current === 0) return
      dragDepthRef.current -= 1
      if (dragDepthRef.current === 0) setIsDragging(false)
    }
    const handleWindowDrop = (event: DragEvent): void => {
      if (!hasDraggedFiles(event)) return
      event.preventDefault()
      dragDepthRef.current = 0
      setIsDragging(false)
      addFiles(Array.from(event.dataTransfer?.files ?? []))
    }
    window.addEventListener('dragenter', handleWindowDragEnter)
    window.addEventListener('dragover', handleWindowDragOver)
    window.addEventListener('dragleave', handleWindowDragLeave)
    window.addEventListener('drop', handleWindowDrop)
    return () => {
      window.removeEventListener('dragenter', handleWindowDragEnter)
      window.removeEventListener('dragover', handleWindowDragOver)
      window.removeEventListener('dragleave', handleWindowDragLeave)
      window.removeEventListener('drop', handleWindowDrop)
    }
  }, [addFiles])

  // 选择文件：最多 5 个，超出时给出提示
  const handlePickFiles = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const picked = Array.from(event.target.files ?? [])
    event.target.value = ''
    addFiles(picked)
  }

  // 粘贴图片：有图片文件时转成待发送附件，否则保留普通文本粘贴
  const handlePaste = (event: React.ClipboardEvent<HTMLFormElement>): void => {
    const clipboard = event.clipboardData
    if (!clipboard) return
    const images = getClipboardImages(clipboard)
    if (images.length === 0) return
    event.preventDefault()
    addFiles(images.map(normalizePastedFile))
  }

  const removeFile = (index: number): void => {
    setFiles((prev) => prev.filter((_, i) => i !== index))
    setFileError('')
  }

  // 展开加号菜单时拉取资料库产物列表
  const loadLibraryArtifacts = useCallback((): void => {
    void window.tutorApi
      .listArtifacts()
      .then((list) => setLibraryArtifacts(list))
      .catch(() => setLibraryArtifacts([]))
  }, [])

  // 资料库产物勾选：选中时从 SQLite 读取正文转成待发送附件（发送时只传路径），再点取消
  const toggleLibraryArtifact = async (artifact: ArtifactDTO): Promise<void> => {
    // 添加/移除附件会改变输入框高度并推动菜单上移，避免指针离开导致子菜单被关闭
    suppressLibraryMenuCloseRef.current = true
    window.setTimeout(() => {
      suppressLibraryMenuCloseRef.current = false
    }, 400)
    setLibraryMenuOpen(true)
    if (selectedLibraryIds.has(artifact.id)) {
      setFiles((prev) => prev.filter((file) => getLibraryAttachment(file)?.id !== artifact.id))
      setFileError('')
      return
    }
    if (files.length >= MAX_FILES) {
      setFileError(`最多上传 ${MAX_FILES} 个文件`)
      return
    }
    try {
      const detail = artifact.path
        ? await window.tutorApi.readArtifactByPath(artifact.path)
        : await window.tutorApi.getArtifact(artifact.id)
      if (!detail) {
        setFileError(`读取「${artifact.title || '未命名产物'}」失败`)
        return
      }
      const fileName =
        artifact.path?.split('/').pop() || `${artifact.title || '未命名产物'}.${artifact.format}`
      const type =
        artifact.format === 'md'
          ? 'text/markdown'
          : artifact.format === 'html'
            ? 'text/html'
            : 'text/plain'
      const file = markLibraryAttachment(new File([detail.content], fileName, { type }), {
        id: artifact.id,
        path: artifact.path,
      })
      addFiles([file])
    } catch {
      setFileError(`读取「${artifact.title || '未命名产物'}」失败`)
    }
  }

  const showCounter = value.length >= maxLength * 0.8
  const hintText = streaming ? 'AI 回复中，可以先写下一条…' : hint
  const tokenUsageView = tokenUsage ? buildTokenUsageView(tokenUsage) : null
  const hasTokenUsage = Boolean(tokenUsageView && (tokenUsageView.prefix || tokenUsageView.context))

  return (
    <div className={cn('mx-auto w-full', variant === 'hero' ? 'max-w-[780px]' : 'max-w-[760px]')}>
      {/* 编辑态提示条：明确告知发送后将替换目标消息并删除其后对话，可随时取消 */}
      {editing && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-border bg-muted px-3 py-1.5 text-[12px] text-muted-foreground">
          <span className="min-w-0 truncate">正在编辑历史消息，发送后将替换该条并删除后续对话</span>
          {onCancelEdit && (
            <Button type="button" variant="ghost" size="xs" className="shrink-0" onClick={onCancelEdit}>
              取消编辑
            </Button>
          )}
        </div>
      )}
      {/* 排队发言列表：回复进行中追加的消息，送达模型前可单条删除或整条清空 */}
      {queue.length > 0 && (
        <div className="mb-2 rounded-xl border border-border bg-muted p-2">
          <div className="mb-1 flex items-center justify-between gap-2 px-1 text-[12px] text-muted-foreground">
            <span className="min-w-0 truncate">
              排队发言（{queue.length}/{MAX_QUEUE_SIZE}）：当前回复告一段落后依次送达
            </span>
            {onClearQueue && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-6 shrink-0 px-2"
                onClick={() => setQueueConfirm({ kind: 'all' })}
              >
                清空
              </Button>
            )}
          </div>
          <div className="max-h-[120px] space-y-1 overflow-y-auto">
            {queue.map((item, index) => (
              <div
                key={item.id}
                className="flex items-center gap-2 rounded-lg bg-card px-2 py-1.5 text-[13px] text-foreground"
              >
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] text-muted-foreground">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate" title={item.text}>
                  {item.text.replace(/\s+/g, ' ').trim()}
                </span>
                {onRemoveQueued && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                    onClick={() => setQueueConfirm({ kind: 'one', id: item.id })}
                    aria-label="删除这条排队发言"
                    title="删除"
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          triggerSend()
        }}
        onPaste={handlePaste}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={handlePickFiles}
        />
        <InputGroup className={cn('relative', isDragging && 'border-primary bg-primary/5')}>
          {(files.length > 0 || isDragging) && (
            <InputGroupAddon align="block-start" className="cursor-default pr-9">
              {isDragging && (
                <div className="flex w-full items-center gap-1.5 text-xs text-muted-foreground">
                  <Paperclip />
                  松开鼠标即可添加文件
                </div>
              )}
              {files.length > 0 && (
                <AttachmentGroup className="w-full">
                  {files.map((file, index) => (
                    <ComposerAttachment
                      key={`${file.name}-${file.lastModified}-${index}`}
                      file={file}
                      onRemove={() => removeFile(index)}
                      onPreview={(picked, src) => setPreviewImage({ src, title: picked.name })}
                      onOpenDocument={
                        getLibraryAttachment(file) && onPreviewArtifact
                          ? () => onPreviewArtifact(file.name)
                          : onOpenLocalFile
                            ? () => {
                                // 待发送区本地文件也支持点击打开（重建 File 时保留的原路径）
                                const localPath =
                                  getLocalFilePath(file) || window.tutorApi.getFilePathForFile(file)
                                if (localPath) onOpenLocalFile(localPath)
                              }
                            : undefined
                      }
                    />
                  ))}
                </AttachmentGroup>
              )}
            </InputGroupAddon>
          )}
          <div className="relative min-h-0 flex-none">
            {/* 文字渲染层：输入框文字透明，由本层渲染全部文字；命令生效时 / 不显示，命令词带背景色 */}
            <div
              ref={highlightRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 select-none overflow-hidden whitespace-pre-wrap break-words p-3 pr-10 text-sm leading-6 text-foreground"
            >
              {activeCommand ? (
                <>
                  <span className="text-transparent">/</span>
                  <span className="rounded bg-muted">{activeCommand[1]}</span>
                  {value.slice(activeCommand[1].length + 1)}
                </>
              ) : (
                value
              )}
              {'\u200b'}
            </div>
            <InputGroupTextarea
              ref={setRefs}
              value={value}
              rows={COLLAPSED_ROWS}
              maxLength={maxLength}
              data-rows={rows}
              onChange={(event) => onChange(event.target.value.slice(0, maxLength))}
              onKeyDown={handleKeyDown}
              onScroll={(event) => {
                // 输入框内部滚动时同步文字渲染层，避免滚动后错位
                if (highlightRef.current) highlightRef.current.scrollTop = event.currentTarget.scrollTop
              }}
              placeholder={editing ? '输入修改后的内容' : placeholder}
              className="relative min-h-0 flex-none resize-none p-3 pr-10 text-sm leading-6 text-transparent caret-foreground transition-[height] duration-200 ease-out will-change-[height]"
            />
          </div>
          {/* 斜杠命令菜单：浮在输入框上方，支持键盘选择与鼠标点击 */}
          {showCommandMenu && (
            <div
              role="listbox"
              aria-label="命令菜单"
              className="absolute bottom-full left-0 z-20 mb-2 w-full max-w-[440px] overflow-hidden rounded-xl border border-border bg-card p-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
            >
              <div className="max-h-[264px] overflow-y-auto">
                {commandCandidates.map((command, index) => (
                  <button
                    key={command.name}
                    type="button"
                    role="option"
                    aria-selected={index === commandIndex}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setCommandIndex(index)}
                    onClick={() => applyCommand(command.name)}
                    className={cn(
                      'flex w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                      index === commandIndex ? 'bg-accent' : 'bg-transparent'
                    )}
                  >
                    <span className="text-[13px] font-medium text-foreground">{command.name}</span>
                    <span className="text-[12px] leading-4 text-muted-foreground">
                      {command.description}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {/* 右上角放大按钮：点击在十行高度与默认高度之间切换 */}
          <InputGroupButton
            type="button"
            size="icon-xs"
            variant="ghost"
            onClick={toggleExpanded}
            aria-label={expanded ? '收起输入框' : '放大输入框'}
            aria-expanded={expanded}
            title={expanded ? '收起输入框（Esc）' : '放大输入框'}
            className="absolute right-2 top-2 z-10 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </InputGroupButton>
          <InputGroupAddon align="block-end" className="max-md:gap-1 max-md:px-2">
            {/* 加号菜单：上传本地文件 / 从资料库选择产物 */}
            <DropdownMenu
              modal={false}
              open={addMenuOpen}
              onOpenChange={(open) => {
                setAddMenuOpen(open)
                if (open) {
                  loadLibraryArtifacts()
                } else {
                  setLibraryMenuOpen(false)
                }
              }}
            >
              <span className="inline-flex">
                <DropdownMenuTrigger asChild>
                  <InputGroupButton
                    size="icon-sm"
                    variant="outline"
                    className="rounded-full"
                    aria-label="添加"
                    title="添加"
                  >
                    <Plus />
                  </InputGroupButton>
                </DropdownMenuTrigger>
              </span>
              <DropdownMenuContent
                align="start"
                side="top"
                className="w-44"
              >
                <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                  <Paperclip />
                  本地文件
                </DropdownMenuItem>
                <DropdownMenuSub
                  open={libraryMenuOpen}
                  onOpenChange={(open) => {
                    if (!open && suppressLibraryMenuCloseRef.current) return
                    setLibraryMenuOpen(open)
                  }}
                >
                  <DropdownMenuSubTrigger>
                    <Library />
                    资料库
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-[300px] w-64 overflow-y-auto">
                    {libraryArtifacts.length === 0 ? (
                      <div className="px-2 py-1.5 text-xs text-muted-foreground">
                        资料库暂无文档
                      </div>
                    ) : (
                      libraryArtifacts.map((artifact) => {
                        const selected = selectedLibraryIds.has(artifact.id)
                        const title = artifact.title || '未命名产物'
                        return (
                          <DropdownMenuCheckboxItem
                            key={artifact.id}
                            checked={selected}
                            onSelect={(event) => event.preventDefault()}
                            onCheckedChange={() => void toggleLibraryArtifact(artifact)}
                            className="gap-2 pl-2 [&>span:first-child]:hidden"
                          >
                            <span
                              aria-hidden
                              className={cn(
                                'flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                                selected
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-input bg-transparent'
                              )}
                            >
                              {selected && <Check className="h-3 w-3" />}
                            </span>
                            <ArtifactFormatIcon
                              format={artifact.format}
                              kind={artifact.kind}
                              path={artifact.path}
                              className="h-4 w-4 shrink-0 text-muted-foreground"
                            />
                            <span className="min-w-0 flex-1 truncate">{title}</span>
                          </DropdownMenuCheckboxItem>
                        )
                      })
                    )}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              </DropdownMenuContent>
            </DropdownMenu>
            {/* 工作空间选择器紧跟加号靠左显示；模型菜单靠右排列 */}
            <ChatWorkspaceMenu
              workspaceId={workspaceId}
              onSelect={onSelectWorkspace}
              className="max-md:max-w-[112px] max-md:px-1.5"
            />
            <ChatModelMenu className="ml-auto max-md:min-w-0 max-md:shrink" sessionId={sessionId} />
            {isCompactCommand ? (
              <InputGroupButton
                type="button"
                size="icon-sm"
                variant="default"
                className="rounded-full"
                disabled={!canSend}
                onClick={runCompact}
                aria-label="执行上下文压缩"
                title="执行上下文压缩"
              >
                <ArrowUp />
              </InputGroupButton>
            ) : sending && onStop && !isBtwCommand ? (
              <InputGroupButton
                type="button"
                size="icon-sm"
                variant="outline"
                className="rounded-full"
                onClick={onStop}
                aria-label="停止生成"
                title="停止生成（同时清空排队）"
              >
                <Square className="fill-current" />
              </InputGroupButton>
            ) : (
              <InputGroupButton
                type="submit"
                size="icon-sm"
                variant="default"
                className="rounded-full"
                disabled={!canSend}
                aria-label="发送"
                title="发送"
              >
                <ArrowUp />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
      {previewImage && (
        <ImageLightbox
          src={previewImage.src}
          title={previewImage.title}
          open
          onOpenChange={(open) => !open && setPreviewImage(null)}
        />
      )}
      {(!hideHint || showCounter || fileError || hasTokenUsage) && (
        <div
          className={cn(
            'mt-1 flex items-center gap-2 px-2 text-[11px] leading-4 text-muted-foreground max-md:gap-1.5 max-md:px-1',
            hintCentered && !hasTokenUsage && !fileError && !showCounter
              ? 'justify-center'
              : 'justify-between'
          )}
        >
          <span className="min-w-0 truncate">{hideHint ? '' : hintText}</span>
          {(hasTokenUsage || fileError || showCounter) && (
          <div className="flex min-w-0 shrink items-center gap-3 max-md:gap-2">
            {hasTokenUsage && tokenUsageView && (
              <span
                className="flex min-w-0 items-center tabular-nums"
                title={tokenUsageView.tooltip}
              >
                <span className="min-w-0 truncate">
                  {tokenUsageView.prefix && <span>{tokenUsageView.prefix}</span>}
                  {tokenUsageView.prefix && tokenUsageView.context && ' '}
                  {tokenUsageView.context && (
                    <span className={tokenUsageView.contextTone}>{tokenUsageView.context}</span>
                  )}
                </span>
                {tokenUsageView.compactThreshold !== null && (
                  <span
                    className="ml-1 inline-flex shrink-0 items-center gap-0.5 text-muted-foreground"
                    title={`自动压缩阈值 ${tokenUsageView.compactThreshold}%`}
                  >
                    <Shrink className="size-3 shrink-0" aria-hidden="true" />
                    {tokenUsageView.compactThreshold}%
                  </span>
                )}
              </span>
            )}
            {fileError ? (
              <span className="shrink-0 text-destructive">{fileError}</span>
            ) : (
              showCounter && (
                <span
                  className={cn(
                    'shrink-0 tabular-nums',
                    value.length >= maxLength ? 'text-destructive' : 'text-muted-foreground'
                  )}
                >
                  {value.length}/{maxLength}
                </span>
              )
            )}
          </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(queueConfirm)}
        onOpenChange={(next) => {
          if (!next) setQueueConfirm(null)
        }}
        title={queueConfirm?.kind === 'all' ? '清空排队发言？' : '删除这条排队发言？'}
        description="删除后不再发送。"
        confirmText={queueConfirm?.kind === 'all' ? '清空' : '删除'}
        destructive
        onConfirm={() => {
          if (!queueConfirm) return
          if (queueConfirm.kind === 'all') onClearQueue?.()
          else onRemoveQueued?.(queueConfirm.id)
        }}
      />
    </div>
  )
}
