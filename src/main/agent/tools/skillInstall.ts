import type { ToolDefinition } from '@earendil-works/pi-coding-agent'
import { getSkillImportDir, installSkillZipFromPath } from '../../services/skills'

// 安装技能工具：把 agent 下载到本机导入目录的 zip 安装到当前账户
// 工具描述即提示词协议，Pi 会自动把描述注入系统提示；工具开关关闭时不注册该工具
const SKILL_INSTALL_DESCRIPTION = `把本机导入目录里的 Skill 压缩包安装到当前账户。
只在用户要求安装某个 Skill 时使用：先用 bash 把 Skill 下载到 ${getSkillImportDir()} 下（命名 <skill-name>.zip），再调用本工具。

参数：
- zipPath：zip 压缩包的绝对路径，必须位于 ${getSkillImportDir()} 之内

返回：JSON 文本，含 installed（{ name, updated }[]，updated 表示更新了已有技能）与 failed（{ name?, error }[]，如与内置技能同名被跳过、压缩包缺 SKILL.md 或 description）。

注意：以工具返回结果为准，不要假装安装成功；失败时按错误信息修正后重试。`

const parameters = {
  type: 'object',
  properties: {
    zipPath: {
      type: 'string',
      description: 'zip 压缩包的本机绝对路径，必须位于 ~/.ai-tutor/skill-imports/ 目录内',
    },
  },
  required: ['zipPath'],
} as never

export const skillInstallTool: ToolDefinition = {
  name: 'skill_install',
  label: '安装技能',
  description: SKILL_INSTALL_DESCRIPTION,
  promptSnippet: '用 skill_install 工具把已下载到本机导入目录的 Skill 压缩包安装到当前账户',
  parameters,
  async execute(_toolCallId: string, params: unknown) {
    const { zipPath } = (params ?? {}) as { zipPath?: unknown }
    if (typeof zipPath !== 'string' || !zipPath.trim()) {
      throw new Error('zipPath 必须是非空的 zip 文件绝对路径')
    }
    const result = installSkillZipFromPath(zipPath.trim())
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      details: result,
    }
  },
} satisfies ToolDefinition
