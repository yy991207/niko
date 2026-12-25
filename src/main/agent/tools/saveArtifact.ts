import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { createDocumentArtifact } from '../../services/library'

// 生成文档产物工具：模型把写好的 Markdown / HTML 文档保存到资料库并绑定当前会话
// 工具描述即提示词协议，Pi 会自动把描述注入系统提示；工具开关关闭时不注册该工具
const SAVE_ARTIFACT_DESCRIPTION = `把生成的文档保存为资料库产物（绑定当前对话，可在资料库和会话产物列表中预览）。
当用户要求写一份文档、讲义、笔记、总结、网页等需要保存和查看的内容时调用本工具，不要只在回复里输出全文。

参数：
- name：文档名称（同时作为资料库里的标题和文件名，如「牛顿第一定律笔记」）
- format：文档格式，只能是 md 或 html
- content：文档完整正文。format=md 时写 Markdown 原文；format=html 时写完整的 HTML 文档（含 <style> 等）

要求：
1. content 必须是完整可独立查看的正文，不要省略、不要写占位符。
2. 调用成功后可在回复里简单说明已保存，不必把全文再贴一遍。`

const MAX_CONTENT_LENGTH = 200_000

const parameters = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description: '文档名称（资料库标题与文件名）',
    },
    format: {
      type: 'string',
      enum: ['md', 'html'],
      description: '文档格式：md（Markdown）或 html（完整 HTML 文档）',
    },
    content: {
      type: 'string',
      description: '文档完整正文（Markdown 原文或完整 HTML）',
    },
  },
  required: ['name', 'format', 'content'],
} as never

// 每个会话创建一个工具实例，执行时把产物绑定到当前会话
export function createSaveArtifactTool(sessionId: string): ToolDefinition {
  return {
    name: 'save_artifact',
    label: '生成文档产物',
    description: SAVE_ARTIFACT_DESCRIPTION,
    promptSnippet: '用 save_artifact 工具把生成的 Markdown / HTML 文档保存为资料库产物',
    parameters,
    async execute(_toolCallId: string, params: unknown) {
      const { name, format, content } = (params ?? {}) as {
        name?: unknown
        format?: unknown
        content?: unknown
      }
      if (typeof name !== 'string' || !name.trim()) {
        throw new Error('name 必须是非空的文档名称')
      }
      if (format !== 'md' && format !== 'html') {
        throw new Error('format 只能是 md 或 html')
      }
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error('content 不能为空')
      }
      if (content.length > MAX_CONTENT_LENGTH) {
        throw new Error(`content 过长（上限 ${MAX_CONTENT_LENGTH} 字符）`)
      }
      const saved = createDocumentArtifact({ sessionId, name, format, content })
      return {
        content: [
          {
            type: 'text' as const,
            text: `已保存文档产物「${saved.title}」，路径：${saved.path}（产物 id：${saved.id}）`,
          },
        ],
        details: saved,
      }
    },
  } satisfies ToolDefinition
}
