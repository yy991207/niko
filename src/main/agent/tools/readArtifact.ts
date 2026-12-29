import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { getArtifactContentSlice, listArtifactsPage } from '../../services/library'

// 资料库产物查询工具：用 SQLite 虚拟路径分段读取产物正文，无需落盘或转换 base64
// 工具描述即提示词协议，Pi 会自动把描述注入系统提示；设置页工具开关关闭时不注册该工具
const READ_ARTIFACT_DESCRIPTION = `查询资料库里的产物（按虚拟路径读取，不需要落盘）。
当用户消息附件清单中出现「用 read_artifact 工具按路径查询详情」或需要查看资料库已有产物时调用本工具，不要尝试用 read 工具访问 artifacts/ 虚拟路径。

调用顺序：
1. 不确定产物 id 或路径时，先用 action=list 列出当前账户的产物目录（按更新时间倒序分页），从中挑选目标。
2. 确定 id 或 path 后，用 action=detail 查询详情并按 offset/limit 分段读取正文；id 与 path 任选其一即可。

参数：
- action：必填，list（列目录）或 detail（查详情与正文）
- page / page_size：仅 list 使用，页码默认 1、每页默认 20 条（上限 50）
- id / path：仅 detail 使用，产物 id 或库内虚拟路径（artifacts/<产物id>/<文件名>）
- offset / limit：仅 detail 使用，正文字符切片起点默认 0、长度默认 8000（上限 20000）；返回 truncated 与 next_offset 时可按 next_offset 继续读取下一段，避免一次性载入过长正文。`

const parameters = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['list', 'detail'],
      description: '操作类型：list 列产物目录，detail 查询单个产物详情与正文切片',
    },
    page: {
      type: 'integer',
      default: 1,
      minimum: 1,
      description: 'list 的页码，从 1 开始',
    },
    page_size: {
      type: 'integer',
      default: 20,
      minimum: 1,
      maximum: 50,
      description: 'list 的每页条数，上限 50',
    },
    id: {
      type: 'string',
      description: 'detail 要查询的产物 id（与 path 二选一）',
    },
    path: {
      type: 'string',
      description: 'detail 要查询的库内虚拟路径（与 id 二选一）',
    },
    offset: {
      type: 'integer',
      default: 0,
      minimum: 0,
      description: 'detail 正文切片的起始字符位置',
    },
    limit: {
      type: 'integer',
      default: 8000,
      minimum: 1,
      maximum: 20000,
      description: 'detail 正文切片的最大字符数，上限 20000',
    },
  },
  required: ['action'],
} as never

function integerParam(value: unknown, name: string, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`${name} 必须是整数`)
  }
  if (value < min || value > max) {
    throw new Error(`${name} 必须在 ${min} 到 ${max} 之间`)
  }
  return value
}

export const readArtifactTool: ToolDefinition = {
  name: 'read_artifact',
  label: '查询资料库产物',
  description: READ_ARTIFACT_DESCRIPTION,
  promptSnippet: '用 read_artifact 工具先列目录再按虚拟路径分段查询资料库产物正文，无需落盘',
  parameters,
  async execute(_toolCallId: string, params: unknown) {
    const input = (params ?? {}) as Record<string, unknown>
    const action = input.action
    if (action !== 'list' && action !== 'detail') {
      throw new Error('action 只能是 list 或 detail')
    }
    let result: unknown
    if (action === 'list') {
      const page = integerParam(input.page, 'page', 1, 1, 1_000_000)
      const pageSize = integerParam(input.page_size, 'page_size', 20, 1, 50)
      result = listArtifactsPage({ page, pageSize })
    } else {
      const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : undefined
      const path = typeof input.path === 'string' && input.path.trim() ? input.path.trim() : undefined
      if (!id && !path) {
        throw new Error('detail 需要提供 id 或 path')
      }
      const offset = integerParam(input.offset, 'offset', 0, 0, 1_000_000)
      const limit = integerParam(input.limit, 'limit', 8000, 1, 20000)
      result = getArtifactContentSlice({ id, path, offset, limit })
    }
    const text = JSON.stringify(result)
    return {
      content: [{ type: 'text' as const, text }],
      details: result,
    }
  },
} satisfies ToolDefinition
