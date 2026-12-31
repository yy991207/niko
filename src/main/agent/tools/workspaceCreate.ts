import { basename, resolve } from 'node:path'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { createWorkspace } from '../../services/workspaces'

// 创建工作空间工具：内置不可删除，设置页可关闭；必须基于机器上已存在的文件夹创建项目
const WORKSPACE_CREATE_DESCRIPTION = `在当前账户下基于机器上已存在的文件夹创建一个工作空间（本地项目目录）。
当用户明确要求新建项目、工作空间或把某个已有文件夹作为项目时调用本工具；创建后由用户在输入框底部的项目选择器里为该对话绑定，本工具不会自动修改当前会话绑定。

参数：
- path：必填，机器上已存在的文件夹绝对路径
- name：可选，项目名称（1~60 字，缺省取文件夹名，不可与已有工作空间重名）
返回新建工作空间的 id、名称和本地目录路径。`

const parameters = {
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: '机器上已存在的文件夹绝对路径',
    },
    name: {
      type: 'string',
      description: '项目名称（1~60 字，缺省取文件夹名）',
    },
  },
  required: ['path'],
} as never

export const workspaceCreateTool: ToolDefinition = {
  name: 'workspace_create',
  label: '创建工作空间',
  description: WORKSPACE_CREATE_DESCRIPTION,
  parameters,
  async execute(_toolCallId: string, input: { path?: string; name?: string }) {
    const folderPath = typeof input.path === 'string' ? input.path.trim() : ''
    if (!folderPath) throw new Error('path 不能为空')
    const name =
      (typeof input.name === 'string' ? input.name.trim() : '') ||
      basename(resolve(folderPath))
    if (!name) throw new Error('无法从路径获取项目名称，请传入 name')
    const workspace = createWorkspace(name, folderPath)
    const result = { success: true, workspace }
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      details: result,
    }
  },
} as never
