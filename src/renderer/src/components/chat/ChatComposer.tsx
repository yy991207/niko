import { useRef, useState, type ReactElement } from 'react'
import { ArrowUp, FileText, Loader2, Paperclip, Plus, X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentMedia,
  AttachmentTitle,
} from '../ui/attachment'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '../ui/input-group'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import ChatModelMenu from './ChatModelMenu'

interface Props {
  value: string
  onChange: (value: string) => void
  // 提交时把待发送附件一并交给父组件处理
  onSend: (files: File[]) => void | Promise<void>
  sending?: boolean
  streaming?: boolean
  placeholder: string
  hint?: string
  maxLength?: number
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>
  // 当前聊天会话 id：模型选择器按会话记住选中的模型；没有会话时只改全局当前模型
  sessionId?: string | null
  // 输入框形态：hero 用于默认会话页（更高的输入区）
  variant?: 'default' | 'hero'
  // 从产物中添加文档按钮回调，未传则不显示
  onAttach?: () => void
  // 是否隐藏底部提示文字（默认会话页只保留操作按钮）
  hideHint?: boolean
}

const DEFAULT_MAX_LENGTH = 500
const MAX_TEXTAREA_HEIGHT = 132
const MAX_FILES = 5
const MAX_FILE_SIZE = 10 * 1024 * 1024

// AI Elements Prompt Input 模式：InputGroup + 附件标签 + 模型/思考强度菜单 + 圆形发送键
export default function ChatComposer({
  value,
  onChange,
  onSend,
  sending = false,
  streaming = false,
  placeholder,
  hint = 'Enter 发送 · Shift+Enter 换行',
  maxLength = DEFAULT_MAX_LENGTH,
  textareaRef,
  sessionId = null,
  variant = 'default',
  onAttach,
  hideHint = false,
}: Props): ReactElement {
  const innerRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [fileError, setFileError] = useState('')

  // 输入框随内容自动增高，超过最大高度后内部滚动
  const resize = (el: HTMLTextAreaElement): void => {
    el.style.height = 'auto'
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)
    el.style.height = `${nextHeight}px`
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden'
  }

  const setRefs = (el: HTMLTextAreaElement | null): void => {
    innerRef.current = el
    if (textareaRef) textareaRef.current = el
    if (el) resize(el)
  }

  const canSend = (Boolean(value.trim()) || files.length > 0) && !sending && !streaming

  const triggerSend = (): void => {
    if (!canSend) return
    const snapshot = files
    setFiles([])
    setFileError('')
    void onSend(snapshot)
    innerRef.current?.focus()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey) return
    // 中文输入法组合态下回车用于选词，不触发发送
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    event.preventDefault()
    triggerSend()
  }

  // 选择文件：最多 5 个、单个不超过 10MB，超出时给出提示
  const handlePickFiles = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const picked = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (picked.length === 0) return
    const accepted: File[] = []
    let error = ''
    for (const file of picked) {
      if (file.size > MAX_FILE_SIZE) {
        error = `「${file.name}」超过 10MB，已跳过`
        continue
      }
      if (files.length + accepted.length >= MAX_FILES) {
        error = `最多上传 ${MAX_FILES} 个文件`
        break
      }
      accepted.push(file)
    }
    if (accepted.length > 0) setFiles((prev) => [...prev, ...accepted])
    setFileError(error)
  }

  const removeFile = (index: number): void => {
    setFiles((prev) => prev.filter((_, i) => i !== index))
    setFileError('')
  }

  const showCounter = value.length >= maxLength * 0.8
  const hintText = streaming ? 'AI 回复中，可以先写下一条…' : hint

  return (
    <div className={cn('mx-auto w-full', variant === 'hero' ? 'max-w-[780px]' : 'max-w-[760px]')}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          triggerSend()
        }}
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
        <InputGroup>
          {files.length > 0 && (
            <InputGroupAddon align="block-start">
              {files.map((file, index) => (
                <Attachment key={`${file.name}-${file.lastModified}-${index}`} size="sm">
                  <AttachmentMedia>
                    <FileText />
                  </AttachmentMedia>
                  <AttachmentContent>
                    <AttachmentTitle>{file.name}</AttachmentTitle>
                  </AttachmentContent>
                  <AttachmentActions>
                    <AttachmentAction
                      aria-label={`移除 ${file.name}`}
                      title="移除附件"
                      onClick={() => removeFile(index)}
                    >
                      <X />
                    </AttachmentAction>
                  </AttachmentActions>
                </Attachment>
              ))}
            </InputGroupAddon>
          )}
          <InputGroupTextarea
            ref={setRefs}
            value={value}
            rows={1}
            maxLength={maxLength}
            onChange={(event) => onChange(event.target.value.slice(0, maxLength))}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className={cn(
              'max-h-[132px] p-3 text-sm leading-6',
              variant === 'hero' ? 'min-h-[60px]' : 'min-h-[44px]'
            )}
          />
          <InputGroupAddon align="block-end">
            {/* 加号菜单：上传文件与从产物添加文档统一收进一个下拉菜单 */}
            <DropdownMenu>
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
              <DropdownMenuContent align="start" side="top" className="w-44">
                <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                  <Paperclip />
                  添加文件
                </DropdownMenuItem>
                {onAttach && (
                  <DropdownMenuItem onSelect={onAttach}>
                    <FileText />
                    从产物中添加文档
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {/* 两个菜单靠右排列：ml-auto 放在第一个菜单（模型）上，与发送按钮相邻 */}
            <ChatModelMenu className="ml-auto" sessionId={sessionId} />
            <InputGroupButton
              type="submit"
              size="icon-sm"
              variant="default"
              className="rounded-full"
              disabled={!canSend}
              aria-label="发送"
              title="发送"
            >
              {sending ? <Loader2 className="animate-spin" /> : <ArrowUp />}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
      {(!hideHint || showCounter || fileError) && (
        <div className="mt-1 flex items-center justify-between gap-2 px-2 text-[11px] leading-4 text-muted-foreground">
          <span className="min-w-0 truncate">{hideHint ? '' : hintText}</span>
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
  )
}
