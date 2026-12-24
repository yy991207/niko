import { randomUUID, createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import { asc, eq } from 'drizzle-orm'
import { getDb } from '../database'
import { skillConfigs } from '../database/schema'
import type { SaveSkillInput, SkillConfigDTO } from '@shared/schemas/settings.schema'

const execFileAsync = promisify(execFile)

// 技能文件集合：相对路径（统一用 /） -> 文本内容
type SkillFiles = Record<string, string>

// 随应用发布的内置技能（位于应用根目录；打包后由 extraResources 放到 resources/skills）
const BUILTIN_SKILL_NAMES = ['textbook-tutor-and-quiz', 'diagnostic-assessment', 'quiz-authoring', 'lecture']

// 内置技能源目录：打包后优先读 resources/skills/<name>，否则读应用根目录（开发模式即项目根）
function getBuiltinSourceDir(name: string): string | null {
  const candidates = [
    process.resourcesPath ? join(process.resourcesPath, 'skills', name) : '',
    join(app.getAppPath(), name),
  ].filter(Boolean)
  return candidates.find((dir) => existsSync(join(dir, 'SKILL.md'))) ?? null
}

// 解析 SKILL.md 开头的 frontmatter（只取 name/description 用于校验，不要求完整 YAML）
function parseFrontmatter(raw: string): { name: string; description: string } {
  const match = raw.match(/^---\s*[\r\n]+([\s\S]*?)[\r\n]+---/)
  if (!match) return { name: '', description: '' }
  const body = match[1]
  const pick = (key: string): string => {
    const line = body.match(new RegExp(`^${key}\\s*:\\s*(.+)$`, 'm'))
    return line ? line[1].trim().replace(/^['"]|['"]$/g, '') : ''
  }
  return { name: pick('name'), description: pick('description') }
}

// 读取一个技能目录下的全部文件为文本（技能只支持文本文件，含二进制文件直接报错）
function readSkillFilesFromDir(dir: string): SkillFiles {
  const files: SkillFiles = {}
  const walk = (current: string, prefix: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        walk(full, rel)
        continue
      }
      if (!entry.isFile()) continue
      const buffer = readFileSync(full)
      if (buffer.subarray(0, 8000).includes(0)) {
        throw new Error(`技能里包含二进制文件（${rel}），只支持文本文件`)
      }
      files[rel] = buffer.toString('utf-8')
    }
  }
  walk(dir, '')
  return files
}

// 把技能文件写到磁盘目录（Pi 技能加载只认磁盘上的 SKILL.md 目录）
function writeSkillFilesToDir(dir: string, files: SkillFiles): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, ...rel.split('/'))
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content, 'utf-8')
  }
}

function parseFiles(row: typeof skillConfigs.$inferSelect): SkillFiles {
  try {
    const parsed = JSON.parse(row.files || '{}')
    return parsed && typeof parsed === 'object' ? (parsed as SkillFiles) : {}
  } catch {
    return {}
  }
}

function toDTO(row: typeof skillConfigs.$inferSelect): SkillConfigDTO {
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled === 1,
    builtin: BUILTIN_SKILL_NAMES.includes(row.name),
    fileCount: Object.keys(parseFiles(row)).length,
    createdAt: row.createdAt,
  }
}

// 启动时把内置技能内容种进数据库（幂等）：已有记录只补文件内容，保留用户设置的开关状态
export function ensureBuiltinSkills(): void {
  const db = getDb()
  const rows = db.select().from(skillConfigs).all()
  for (const name of BUILTIN_SKILL_NAMES) {
    const sourceDir = getBuiltinSourceDir(name)
    if (!sourceDir) continue
    const row = rows.find((item) => item.name === name)
    if (!row) {
      const files = readSkillFilesFromDir(sourceDir)
      db.insert(skillConfigs)
        .values({
          id: randomUUID(),
          name,
          dirPath: '',
          enabled: 1,
          files: JSON.stringify(files),
          createdAt: Date.now(),
        })
        .run()
      continue
    }
    if (Object.keys(parseFiles(row)).length === 0) {
      // 旧版本只登记了磁盘目录，这里把内置技能内容补进数据库
      const files = readSkillFilesFromDir(sourceDir)
      db.update(skillConfigs)
        .set({ files: JSON.stringify(files), dirPath: '' })
        .where(eq(skillConfigs.id, row.id))
        .run()
    }
  }
}

// 指定名字的技能当前是否启用（内容必须含 SKILL.md）
export function isSkillEnabled(name: string): boolean {
  const row = getDb().select().from(skillConfigs).all().find((item) => item.name === name)
  return !!row && row.enabled === 1 && !!parseFiles(row)['SKILL.md']
}

// 读取技能内某个文件的内容（如 lecture 的 rules/conversation.md）；不存在返回空串
export function getSkillFile(name: string, relPath: string): string {
  const row = getDb().select().from(skillConfigs).all().find((item) => item.name === name)
  if (!row) return ''
  return parseFiles(row)[relPath] ?? ''
}

export function listSkills(): SkillConfigDTO[] {
  return getDb().select().from(skillConfigs).orderBy(asc(skillConfigs.createdAt)).all().map(toDTO)
}

// 仅用于切换启用状态（内容导入走 importSkillZip）
export function saveSkill(input: SaveSkillInput): SkillConfigDTO {
  const db = getDb()
  const row = db.select().from(skillConfigs).where(eq(skillConfigs.id, input.id)).get()
  if (!row) throw new Error('技能配置不存在')
  const enabled = input.enabled ? 1 : 0
  db.update(skillConfigs).set({ enabled }).where(eq(skillConfigs.id, input.id)).run()
  return toDTO({ ...row, enabled })
}

// 删除技能：内置技能不允许删除（只能关闭），导入的删除数据库记录即可（磁盘缓存由同步时清理）
export function deleteSkill(id: string): void {
  const db = getDb()
  const row = db.select().from(skillConfigs).where(eq(skillConfigs.id, id)).get()
  if (!row) return
  if (BUILTIN_SKILL_NAMES.includes(row.name)) {
    throw new Error('内置技能不能删除，只能关闭')
  }
  db.delete(skillConfigs).where(eq(skillConfigs.id, id)).run()
}

// 解压 zip 到指定目录：Windows 用系统自带 PowerShell Expand-Archive，其它平台用 unzip
async function extractZip(zipPath: string, destDir: string): Promise<void> {
  if (process.platform === 'win32') {
    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Expand-Archive -LiteralPath $env:AI_TUTOR_ZIP -DestinationPath $env:AI_TUTOR_DEST -Force',
      ],
      {
        env: { ...process.env, AI_TUTOR_ZIP: zipPath, AI_TUTOR_DEST: destDir },
        windowsHide: true,
      }
    )
    return
  }
  await execFileAsync('unzip', ['-o', '-q', zipPath, '-d', destDir])
}

// 在解压结果里定位技能根目录（含 SKILL.md）：根目录或唯一的一级子目录
function findSkillRoot(extractDir: string): string | null {
  if (existsSync(join(extractDir, 'SKILL.md'))) return extractDir
  const subDirs = readdirSync(extractDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== '__MACOSX')
    .map((entry) => join(extractDir, entry.name))
    .filter((dir) => existsSync(join(dir, 'SKILL.md')))
  if (subDirs.length > 1) {
    throw new Error('压缩包里包含多个技能，请一次导入一个技能')
  }
  return subDirs[0] ?? null
}

// 压缩包导入技能：解压到临时目录 → 校验 SKILL.md → 全部文件内容写入数据库 → 临时目录清理
export async function importSkillZip(zipPath: string): Promise<SkillConfigDTO> {
  const zip = resolve(zipPath)
  if (!existsSync(zip) || !statSync(zip).isFile()) throw new Error('压缩包不存在')
  if (!/\.zip$/i.test(zip)) throw new Error('只支持 .zip 压缩包')

  const tempDir = join(tmpdir(), `ai-tutor-skill-import-${randomUUID()}`)
  mkdirSync(tempDir, { recursive: true })
  let name = ''
  let files: SkillFiles = {}
  try {
    try {
      await extractZip(zip, tempDir)
    } catch {
      throw new Error('压缩包解压失败，请确认是有效的 zip 文件')
    }
    const skillRoot = findSkillRoot(tempDir)
    if (!skillRoot) throw new Error('压缩包里没有找到 SKILL.md')
    files = readSkillFilesFromDir(skillRoot)
    const meta = parseFrontmatter(files['SKILL.md'] ?? '')
    if (!meta.name || !meta.description) {
      throw new Error('SKILL.md 开头缺少 name 或 description，无法加载为技能')
    }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(meta.name) || meta.name.length > 64) {
      throw new Error('SKILL.md 的 name 只能由小写字母、数字和连字符组成（最长 64 位）')
    }
    name = meta.name
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }

  const db = getDb()
  const existing = db.select().from(skillConfigs).all().find((row) => row.name === name)
  if (existing) {
    if (BUILTIN_SKILL_NAMES.includes(name)) {
      throw new Error(`与内置技能同名（${name}），请修改 SKILL.md 的 name 后再导入`)
    }
    db.update(skillConfigs)
      .set({ files: JSON.stringify(files), enabled: 1, dirPath: '' })
      .where(eq(skillConfigs.id, existing.id))
      .run()
    return toDTO({ ...existing, files: JSON.stringify(files), enabled: 1, dirPath: '' })
  }
  const row = {
    id: randomUUID(),
    name,
    dirPath: '',
    enabled: 1,
    files: JSON.stringify(files),
    createdAt: Date.now(),
  }
  db.insert(skillConfigs).values(row).run()
  return toDTO(row)
}

// 把启用技能从数据库同步到 Pi 的技能目录（agentDir/skills/<name>），返回目录列表供 additionalSkillPaths 使用。
// 按内容哈希判断是否需要重写：内容没变且目录还在就直接复用，不重复写盘；关闭/删除的技能目录一并清理。
export function syncEnabledSkillsToPi(agentDir: string): string[] {
  const targetRoot = join(agentDir, 'skills')
  mkdirSync(targetRoot, { recursive: true })
  const manifestPath = join(agentDir, 'skills-manifest.json')
  let manifest: Record<string, string> = {}
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf-8'))
    if (parsed && typeof parsed === 'object') manifest = parsed as Record<string, string>
  } catch {
    manifest = {}
  }

  const rows = getDb().select().from(skillConfigs).where(eq(skillConfigs.enabled, 1)).all()
  const nextManifest: Record<string, string> = {}
  const dirs: string[] = []
  for (const row of rows) {
    const files = parseFiles(row)
    if (!files['SKILL.md']) continue
    const hash = createHash('sha1').update(JSON.stringify(files)).digest('hex').slice(0, 16)
    const dir = join(targetRoot, row.name)
    if (manifest[row.name] !== hash || !existsSync(join(dir, 'SKILL.md'))) {
      rmSync(dir, { recursive: true, force: true })
      writeSkillFilesToDir(dir, files)
    }
    nextManifest[row.name] = hash
    dirs.push(dir)
  }

  // 清理已关闭或已删除的技能目录（Pi 技能目录里不在启用名单的文件夹）
  for (const entry of readdirSync(targetRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (!nextManifest[entry.name]) rmSync(join(targetRoot, entry.name), { recursive: true, force: true })
  }
  writeFileSync(manifestPath, JSON.stringify(nextManifest), 'utf-8')
  return dirs
}
