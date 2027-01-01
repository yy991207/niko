import { app } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, sep } from 'node:path'
import type { LocalFileOpenApp } from '@shared/schemas/ipc'

// 本机文件的「打开方式」能力：枚举可打开某文件的应用（仅 macOS），并按指定应用打开
// 枚举走 macOS 自带 osascript（JXA 调用 NSWorkspace），不引入原生编译模块

// 下拉里最多展示的应用数量，避免长列表
const MAX_OPEN_WAYS = 12

// 仅保留系统/用户标准应用目录下的 .app，过滤工作区、缓存目录里的辅助应用
const ALLOWED_ROOTS = ['/Applications', '/System/Applications', join(homedir(), 'Applications')]

// JXA 脚本：argv[0] 为文件路径，输出可打开该文件的应用（每行：应用路径\t本地化显示名）
const LIST_APPS_JXA = `
ObjC.import('AppKit')
function run(argv) {
  var urls = $.NSWorkspace.sharedWorkspace.URLsForApplicationsToOpenURL($.NSURL.fileURLWithPath(argv[0]))
  var fm = $.NSFileManager.defaultManager
  var out = []
  var count = urls.count
  for (var i = 0; i < count; i++) {
    var path = ObjC.unwrap(urls.objectAtIndex(i).path)
    var displayName = ObjC.unwrap(fm.displayNameAtPath(path)) || ''
    out.push(path + '\\t' + displayName)
  }
  return out.join('\\n')
}
`

// 应用图标 data URL 缓存：同一应用多个附件只取一次图标
const iconCache = new Map<string, string>()

// 计算允许目录的真实路径（/System/Applications 等可能为符号链接），用于后续前缀判断
function allowedRoots(): string[] {
  return ALLOWED_ROOTS.map((root) => {
    try {
      return realpathSync(root)
    } catch {
      return root
    }
  })
}

// 判断应用是否位于标准应用目录下
function isInAllowedRoots(appPath: string, roots: string[]): boolean {
  let real: string
  try {
    real = realpathSync(appPath)
  } catch {
    return false
  }
  return roots.some((root) => real.startsWith(root.endsWith(sep) ? root : root + sep))
}

// 取应用图标 data URL；取不到时返回空串（前端只显示应用名）
async function loadAppIcon(appPath: string): Promise<string> {
  const cached = iconCache.get(appPath)
  if (cached !== undefined) return cached
  try {
    const icon = await app.getFileIcon(appPath, { size: 'normal' })
    const dataUrl = icon.isEmpty() ? '' : icon.toDataURL()
    iconCache.set(appPath, dataUrl)
    return dataUrl
  } catch {
    iconCache.set(appPath, '')
    return ''
  }
}

// 调用 JXA 枚举可打开该文件的应用（路径 + 本地化显示名），失败时返回空数组（由上层显示「无更多可选应用」）
function queryApps(filePath: string): Promise<{ path: string; displayName: string }[]> {
  return new Promise((resolve) => {
    execFile(
      'osascript',
      ['-l', 'JavaScript', '-e', LIST_APPS_JXA, filePath],
      { timeout: 5000, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve([])
          return
        }
        resolve(
          stdout
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line.includes('\t'))
            .map((line) => {
              const [path = '', displayName = ''] = line.split('\t')
              return { path: path.trim(), displayName: displayName.trim() }
            })
            .filter((item) => item.path.endsWith('.app'))
        )
      }
    )
  })
}

// 列出可打开该本机文件的应用：过滤非标准目录、按应用名去重、截断到上限并附图标
export async function listOpenWays(filePath: string): Promise<LocalFileOpenApp[]> {
  if (process.platform !== 'darwin') return []
  if (!isAbsolute(filePath) || !existsSync(filePath)) return []
  const roots = allowedRoots()
  const found = await queryApps(filePath)
  const seenNames = new Set<string>()
  const picked: { name: string; path: string }[] = []
  for (const item of found) {
    if (picked.length >= MAX_OPEN_WAYS) break
    if (!isInAllowedRoots(item.path, roots)) continue
    const name = item.displayName.replace(/\.app$/i, '') || basename(item.path).replace(/\.app$/i, '')
    const key = name.toLowerCase()
    if (seenNames.has(key)) continue
    seenNames.add(key)
    picked.push({ name, path: item.path })
  }
  return Promise.all(
    picked.map(async ({ name, path }) => ({ name, path, icon: await loadAppIcon(path) }))
  )
}

// 用指定应用（.app 路径）打开本机文件；非 macOS 或参数非法时返回错误原因
export async function openFileWithApp(
  filePath: string,
  appPath: string
): Promise<{ success: boolean; error?: string }> {
  if (process.platform !== 'darwin') return { success: false, error: '当前系统不支持指定应用打开' }
  if (!isAbsolute(filePath) || !isAbsolute(appPath)) {
    return { success: false, error: '路径必须是绝对路径' }
  }
  if (!appPath.toLowerCase().endsWith('.app')) return { success: false, error: '应用路径无效' }
  if (!existsSync(filePath)) return { success: false, error: '文件不存在' }
  if (!existsSync(appPath)) return { success: false, error: '应用不存在' }
  return new Promise((resolve) => {
    const child = spawn('open', ['-a', appPath, filePath], { windowsHide: true })
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8')
    })
    child.on('error', (err) => resolve({ success: false, error: err.message }))
    child.on('close', (code) => {
      if (code === 0) resolve({ success: true })
      else resolve({ success: false, error: stderr.trim() || `打开失败（退出码 ${code ?? 1}）` })
    })
  })
}
