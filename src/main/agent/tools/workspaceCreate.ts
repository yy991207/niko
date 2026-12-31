import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { createWorkspace } from '../../services/workspaces'

// 创建工作空间工具：内置不可删除，设置页可关闭；仅允许在应用数据目录下创建项目文件夹
const WORKSPACE_CREATE_DESCRIPTION = `在当前账户下创建一个新的工作空间（本地项目目录）。
当用户明确要求新建项目、工作空间或新的独立工作目录时调用本工具；创建后由用户在输入框底部的项目选择器里为该对话绑定，本工具不会自动修改当前会话绑定。

参数：
- name：必填，项目名称（1~60 字，不可与已有工作空间重名）
返回新建工作空间的 id、名称和本地目录路径。`

const parameters = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description: '项目名称（1~60 字）',
    },
  },
  required: ['name'],
} as never

export const workspaceCreateTool: ToolDefinition = {
  name: 'workspace_create',
  label: '创建工作空间',
  description: WORKSPACE_CREATE_DESCRIPTION,
  parameters,
  async execute(_toolCallId: string, input: { name?: string }) {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (!name) throw new Error('name 不能为空')
    const workspace = createWorkspace(name)
    const result = { success: true, workspace }
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      details: result,
    }
  },
} as never
