import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { A2uiSurface, type ReactCatalogComponent } from '@a2ui/react'
import { renderMarkdown } from '@a2ui/markdown-it'
import {
  MessageProcessor,
  injectBasicCatalogStyles,
  setMarkdownRenderer,
  type SurfaceModel,
} from '@a2ui/web_core/v1_0'
import { chatCatalog } from './catalog'
import './a2ui.css'
import type { A2uiActionPayload } from '@renderer/utils/a2ui'

// 全局只初始化一次基础样式与 markdown 渲染器
injectBasicCatalogStyles()
setMarkdownRenderer(renderMarkdown)

// 从代码块文本中切出所有已完整的顶层 JSON 对象（支持流式追加，不完整部分暂不返回）
function extractCompleteJsonObjects(source: string): { values: unknown[]; consumed: number } {
  const values: unknown[] = []
  let depth = 0
  let inString = false
  let escaped = false
  let start = -1
  let consumed = 0
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '{' || ch === '[') {
      if (depth === 0) start = i
      depth += 1
      continue
    }
    if (ch === '}' || ch === ']') {
      if (depth === 0) continue
      depth -= 1
      if (depth === 0 && start >= 0) {
        const text = source.slice(start, i + 1)
        try {
          const parsed: unknown = JSON.parse(text)
          if (Array.isArray(parsed)) values.push(...parsed)
          else values.push(parsed)
        } catch {
          // 单条 JSON 解析失败时跳过，等待后续消息
        }
        consumed = i + 1
        start = -1
      }
    }
  }
  return { values, consumed }
}

interface A2uiBlockProps {
  code: string
  closed: boolean
  // 界面上的交互动作（如点击“提交答案”）回调，由上层转成用户发言发给模型
  onAction?: (action: A2uiActionPayload) => void
}

// 单个 A2UI 代码块：把流式到达的消息增量送入处理器并渲染所有 surface
export default function A2uiBlock({ code, closed, onAction }: A2uiBlockProps): ReactElement | null {
  const processorRef = useRef<MessageProcessor<ReactCatalogComponent> | null>(null)
  const processedRef = useRef(0)
  // 处理器只创建一次，用 ref 取最新的回调，避免闭包拿到旧的 onAction
  const onActionRef = useRef(onAction)
  onActionRef.current = onAction
  const [surfaces, setSurfaces] = useState<SurfaceModel<ReactCatalogComponent>[]>([])
  const [failed, setFailed] = useState(false)

  // 初始化处理器并订阅 surface 变化
  useEffect(() => {
    const processor = new MessageProcessor<ReactCatalogComponent>([chatCatalog], (action) => {
      onActionRef.current?.(action as A2uiActionPayload)
    })
    processorRef.current = processor
    const sync = (): void =>
      setSurfaces(Array.from(processor.getSurfaces().values()))
    const created = processor.onSurfaceCreated(sync)
    const deleted = processor.onSurfaceDeleted(sync)
    return () => {
      created.unsubscribe()
      deleted.unsubscribe()
      processor.dispose()
      processorRef.current = null
      processedRef.current = 0
    }
  }, [])

  // 每次代码内容变化，只处理新到达的完整消息
  useEffect(() => {
    const processor = processorRef.current
    if (!processor) return
    const { values, consumed } = extractCompleteJsonObjects(code.slice(processedRef.current))
    if (values.length === 0) {
      setFailed(closed && code.trim().length > 0)
      return
    }
    processedRef.current += consumed
    let anyError = false
    for (const value of values) {
      try {
        const errors = processor.processMessagesWithErrors(value)
        if (errors.length > 0) anyError = true
      } catch {
        anyError = true
      }
    }
    setSurfaces(Array.from(processor.getSurfaces().values()))
    setFailed(anyError && processor.getSurfaces().size === 0)
  }, [code, closed])

  if (surfaces.length === 0) {
    // 流式生成中显示占位；闭合后仍解析失败则提示无法渲染，避免原始 JSON 暴露在正文
    return (
      <div className="my-2 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
        {failed ? '界面数据解析失败' : '正在生成界面…'}
      </div>
    )
  }

  return (
    <div className="a2ui-surfaces my-2 space-y-3">
      {surfaces.map((surface) => (
        <A2uiSurface key={surface.id} surface={surface} />
      ))}
    </div>
  )
}
