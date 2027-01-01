import { existsSync, statSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import {
  createWorkspace,
  deleteWorkspace,
  findWorkspace,
  listWorkspaces,
  relocateWorkspace,
} from '../../services/workspaces'

// 管理工作空间工具：内置不可删除，设置页可关闭；只维护机器上已有文件夹的记录
const WORKSPACE_MANAGE_DESCRIPTION = `管理当前账户的工作空间（本地项目目录）。
工作空间是机器上已有文件夹的记录，只保存绝对路径、不托管文件，用于给会话提供默认工作目录。

参数：
- action：必填，取值为 list / create / relocate / delete
- list：列出当前账户最近使用的工作空间（最多 10 条，含 id、名称、路径与 available 表示磁盘上文件夹是否还在）
- create：基于机器上已存在的文件夹新建工作空间，path 必填（文件夹绝对路径），name 可选（项目名称，1~60 字，缺省取文件夹名，不可与已有工作空间重名）
- relocate：更新已有工作空间的文件夹路径，workspace 必填（项目 id 或项目名称），path 必填（新的文件夹绝对路径，必须已存在）
- delete：删除工作空间记录，workspace 必填（项目 id 或项目名称）

要求：
1. 当用户说「项目文件夹被我挪了 / 改名了 / 路径不对」时，先用 list 找到对应项目，再对同一项目调用 relocate，不要新建一个同名项目。
2. relocate 只改记录里的路径、不移动磁盘文件；已绑定该项目的会话会在下一轮自动跟到新路径；新路径不能是其它项目正在使用的文件夹。
3. delete 只删除记录、不删除磁盘文件夹；绑定该项目的会话会变为未分类，之后使用默认工作区。
4. 任何 action 都不校验调用者的当前目录，工作空间只按账户隔离；不确定项目名称时先用 list 查询，不要猜测 id。`

const parameters = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['list', 'create', 'relocate', 'delete'],
      description: '操作类型：list 列出工作空间，create 新建，relocate 更新文件夹路径，delete 删除记录',
    },
    path: {
      type: 'string',
      description: 'create / relocate 时的文件夹绝对路径（必须是机器上已存在的文件夹）',
    },
    name: {
      type: 'string',
      description: 'create 时的项目名称（1~60 字，缺省取文件夹名）',
    },
    workspace: {
      type: 'string',
      description: 'relocate / delete 时的项目标识：工作空间 id 或项目名称',
    },
  },
  required: ['action'],
} as never

function requireText(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${name} 不能为空`)
  }
  return value.trim()
}

// 实时判断文件夹是否还在磁盘上（不写入共享 DTO，仅本工具展示用）
function isDirectoryOnDisk(dirPath: string): boolean {
  try {
    return existsSync(dirPath) && statSync(dirPath).isDirectory()
  } catch {
    return false
  }
}

export const workspaceManageTool: ToolDefinition = {
  name: 'workspace_manage',
  label: '管理工作空间',
  description: WORKSPACE_MANAGE_DESCRIPTION,
  parameters,
  async execute(_toolCallId: string, params: unknown) {
    const input = (params ?? {}) as Record<string, unknown>
    const action = input.action
    let result: unknown
    if (action === 'list') {
      result = {
        workspaces: listWorkspaces().map((workspace) => ({
          ...workspace,
          available: isDirectoryOnDisk(workspace.path),
        })),
      }
    } else if (action === 'create') {
      const folderPath = requireText(input.path, 'create 的 path')
      const name =
        (typeof input.name === 'string' ? input.name.trim() : '') ||
        basename(resolve(folderPath))
      if (!name) throw new Error('无法从路径获取项目名称，请传入 name')
      result = { success: true, workspace: createWorkspace(name, folderPath) }
    } else if (action === 'relocate') {
      const ref = typeof input.workspace === 'string' ? input.workspace.trim() : ''
      const newPath = typeof input.path === 'string' ? input.path.trim() : ''
      if (!ref || !newPath) throw new Error('relocate 需要 workspace 与 path')
      result = { success: true, workspace: relocateWorkspace(ref, newPath) }
    } else if (action === 'delete') {
      const ref = requireText(input.workspace, 'delete 的 workspace')
      const target = findWorkspace(ref)
      if (!target) throw new Error('工作空间不存在或无权访问')
      deleteWorkspace(target.id)
      result = { success: true, deleted: target.id }
    } else {
      throw new Error('action 只能是 list / create / relocate / delete')
    }
    const text = JSON.stringify(result)
    return {
      content: [{ type: 'text' as const, text }],
      details: result,
    }
  },
} as never
