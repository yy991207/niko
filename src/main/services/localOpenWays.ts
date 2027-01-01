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

// JXA 脚本：argv[0] 为文件路径，输出可打开该文件的应用
// 每行：应用路径\t本地化显示名\t32px PNG 图标 base64（Electron 的 app.getFileIcon 对 .app 目录只返通用图标，故图标也在这里取）
const LIST_APPS_JXA = `
ObjC.import('AppKit')
function run(argv) {
  var urls = $.NSWorkspace.sharedWorkspace.URLsForApplicationsToOpenURL($.NSURL.fileURLWithPath(argv[0]))
  var fm = $.NSFileManager.defaultManager
  var ws = $.NSWorkspace.sharedWorkspace
  var out = []
  var count = urls.count
  for (var i = 0; i < count; i++) {
    var path = ObjC.unwrap(urls.objectAtIndex(i).path)
    var displayName = ObjC.unwrap(fm.displayNameAtPath(path)) || ''
    var iconBase64 = ''
    try {
      var icon = ws.iconForFile(path)
      var rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel($(), 32, 32, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0)
      var ctx = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep)
      $.NSGraphicsContext.saveGraphicsState
      $.NSGraphicsContext.setCurrentContext(ctx)
      icon.drawInRectFromRectOperationFraction($.NSMakeRect(0, 0, 32, 32), $.NSZeroRect, $.NSCompositingOperationSourceOver, 1.0)
      $.NSGraphicsContext.restoreGraphicsState
      var png = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $())
      iconBase64 = ObjC.unwrap(png.base64EncodedStringWithOptions(0)) || ''
    } catch (e) {
      iconBase64 = ''
    }
    out.push(path + '\\t' + displayName + '\\t' + iconBase64)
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

// 调用 JXA 枚举可打开该文件的应用（路径、显示名、图标 base64），失败时返回空数组（由上层显示「无更多可选应用」）
function queryApps(
  filePath: string
): Promise<{ path: string; displayName: string; iconBase64: string }[]> {
  return new Promise((resolve) => {
    execFile(
      'osascript',
      ['-l', 'JavaScript', '-e', LIST_APPS_JXA, filePath],
      { timeout: 5000, maxBuffer: 4 * 1024 * 1024 },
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
              const [path = '', displayName = '', iconBase64 = ''] = line.split('\t')
              return {
                path: path.trim(),
                displayName: displayName.trim(),
                iconBase64: iconBase64.trim(),
              }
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
  const picked: { name: string; path: string; iconBase64: string }[] = []
  for (const item of found) {
    if (picked.length >= MAX_OPEN_WAYS) break
    if (!isInAllowedRoots(item.path, roots)) continue
    const name = item.displayName.replace(/\.app$/i, '') || basename(item.path).replace(/\.app$/i, '')
    const key = name.toLowerCase()
    if (seenNames.has(key)) continue
    seenNames.add(key)
    picked.push({ name, path: item.path, iconBase64: item.iconBase64 })
  }
  return picked.map(({ name, path, iconBase64 }) => {
    let icon = iconCache.get(path)
    if (icon === undefined) {
      icon = iconBase64 ? `data:image/png;base64,${iconBase64}` : ''
      iconCache.set(path, icon)
    }
    return { name, path, icon }
  })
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
