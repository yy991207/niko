import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import {
  createArtifactFolder,
  deleteArtifactFolder,
  findArtifactFolder,
  listArtifactFolders,
  listArtifacts,
  moveArtifactToFolder,
  renameArtifactFolder,
} from '../../services/library'

// 资料库文件夹归类工具：内置工具，不可删除，可在设置页工具列表中关闭
// 工具描述即提示词协议，Pi 会自动把描述注入系统提示；关闭开关时不注册该工具
const ARTIFACT_FOLDER_DESCRIPTION = `管理资料库的自定义文件夹（支持最多 5 层嵌套），并把产物归入文件夹（仅操作当前账户的资料库）。
当用户要求给资料库建文件夹/子文件夹、重命名/删除文件夹、把某份产物归类到文件夹或移出文件夹时调用本工具。

参数：
- action：必填，取值为 list / create / rename / delete / move
- list：列出所有文件夹及各自 id、名称、父文件夹、完整路径与层级
- create：新建文件夹，folder 必填（文件夹名，1~30 字，同级不可重名），parent 可选（父文件夹 id 或完整路径，空为顶层；最多 5 层）
- rename：重命名文件夹，folder 为目标文件夹（id、完整路径或名称），new_name 必填
- delete：删除文件夹及其所有子文件夹，folder 必填；只解除归类，子树内产物会回到「未归类」，不会删除产物
- move：移动产物，artifact 必填（产物 id 或完整标题），folder 填目标文件夹（id、完整路径或名称），传空串表示移出到「未归类」

要求：
1. 不确定文件夹或产物名称时，先用 list 或 read_artifact 查询，不要猜测 id；同名文件夹请用 id 或完整路径（父/子）。
2. 一份产物同时只属于一个文件夹，重复移动会覆盖原归类。`

const parameters = {
  type: 'object',
  properties: {
    action: {
      type: 'string',
      enum: ['list', 'create', 'rename', 'delete', 'move'],
      description: '操作类型：list 列文件夹，create 新建，rename 重命名，delete 删除，move 移动产物归类',
    },
    folder: {
      type: 'string',
      description: '目标文件夹（id、完整路径或名称）；create 时为新建的文件夹名，move 传空串表示未归类',
    },
    parent: {
      type: 'string',
      description: 'create 时的父文件夹（id 或完整路径），不传或空串表示新建顶层文件夹',
    },
    new_name: {
      type: 'string',
      description: 'rename 时的新文件夹名（1~30 字）',
    },
    artifact: {
      type: 'string',
      description: 'move 时的产物标识：产物 id 或完整标题',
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

// 按 id 或完整标题查当前账户的产物，标题命中多条时要求改用 id
function findArtifactRef(ref: string): string {
  const key = ref.trim()
  const rows = listArtifacts()
  const byId = rows.find((item) => item.id === key)
  if (byId) return byId.id
  const byTitle = rows.filter((item) => item.title === key)
  if (byTitle.length === 1) return byTitle[0].id
  if (byTitle.length === 0) throw new Error('未找到对应产物，请先用 read_artifact 查询')
  throw new Error('存在多份同名产物，请改用产物 id')
}

export const artifactFolderTool: ToolDefinition = {
  name: 'artifact_folder',
  label: '资料库文件夹归类',
  description: ARTIFACT_FOLDER_DESCRIPTION,
  promptSnippet: '用 artifact_folder 工具管理资料库自定义文件夹并归类产物',
  parameters,
  async execute(_toolCallId: string, params: unknown) {
    const input = (params ?? {}) as Record<string, unknown>
    const action = input.action
    let result: unknown
    if (action === 'list') {
      const folders = listArtifactFolders()
      const counts = new Map<string, number>()
      for (const item of listArtifacts()) {
        if (item.folder_id) counts.set(item.folder_id, (counts.get(item.folder_id) ?? 0) + 1)
      }
      const byId = new Map(folders.map((folder) => [folder.id, folder]))
      // 计算文件夹完整路径（父/子）与层级，便于 Agent 区分同名文件夹
      const pathOf = (folder: (typeof folders)[number]): string[] => {
        const names: string[] = []
        let current: (typeof folders)[number] | undefined = folder
        const seen = new Set<string>()
        while (current && !seen.has(current.id)) {
          seen.add(current.id)
          names.unshift(current.name)
          current = current.parent_id ? byId.get(current.parent_id) : undefined
        }
        return names
      }
      result = {
        folders: folders.map((folder) => {
          const names = pathOf(folder)
          return {
            id: folder.id,
            name: folder.name,
            parent_id: folder.parent_id,
            path: names.join('/'),
            depth: names.length,
            artifact_count: counts.get(folder.id) ?? 0,
          }
        }),
      }
    } else if (action === 'create') {
      const parentRef = typeof input.parent === 'string' ? input.parent.trim() : ''
      let parentId = ''
      if (parentRef) {
        const parent = findArtifactFolder(parentRef)
        if (!parent) throw new Error('父文件夹不存在，请先用 list 查询')
        parentId = parent.id
      }
      const folder = createArtifactFolder(requireText(input.folder, 'folder'), parentId)
      result = { success: true, folder }
    } else if (action === 'rename') {
      const ref = requireText(input.folder, 'folder')
      const target = findArtifactFolder(ref)
      if (!target) throw new Error('文件夹不存在，请先用 list 查询')
      renameArtifactFolder(target.id, requireText(input.new_name, 'new_name'))
      result = { success: true }
    } else if (action === 'delete') {
      const ref = requireText(input.folder, 'folder')
      const target = findArtifactFolder(ref)
      if (!target) throw new Error('文件夹不存在，请先用 list 查询')
      deleteArtifactFolder(target.id)
      result = { success: true }
    } else if (action === 'move') {
      const artifactId = findArtifactRef(requireText(input.artifact, 'artifact'))
      const folderRef = typeof input.folder === 'string' ? input.folder.trim() : ''
      let folderId = ''
      if (folderRef) {
        const target = findArtifactFolder(folderRef)
        if (!target) throw new Error('文件夹不存在，请先用 list 查询')
        folderId = target.id
      }
      moveArtifactToFolder(artifactId, folderId)
      result = { success: true, artifact_id: artifactId, folder_id: folderId }
    } else {
      throw new Error('action 只能是 list / create / rename / delete / move')
    }
    const text = JSON.stringify(result)
    return {
      content: [{ type: 'text' as const, text }],
      details: result,
    }
  },
} satisfies ToolDefinition
