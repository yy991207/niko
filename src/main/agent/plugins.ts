import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { PLUGIN_DEFINITIONS } from '@shared/schemas/settings.schema'
import { getEnabledPlugins } from '../services/settings'

// 把设置页启用的插件解析成 Pi 扩展入口文件的绝对路径（路径不存在时跳过，避免扩展加载报错）
export function resolveEnabledPluginExtensions(): string[] {
  const enabled = new Set(getEnabledPlugins())
  const paths: string[] = []
  for (const plugin of PLUGIN_DEFINITIONS) {
    if (!enabled.has(plugin.id)) continue
    const entryPath = join(app.getAppPath(), 'node_modules', plugin.packageName, plugin.entry)
    if (existsSync(entryPath)) paths.push(entryPath)
  }
  return paths
}
