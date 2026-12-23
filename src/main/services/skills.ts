import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import { asc, eq } from 'drizzle-orm'
import { getDb } from '../database'
import { skillConfigs } from '../database/schema'
import type { SaveSkillInput, SkillConfigDTO } from '@shared/schemas/settings.schema'

const execFileAsync = promisify(execFile)

// Pi Agent 的用户技能目录：压缩包解压到这里（每个技能一个文件夹），主进程通过 additionalSkillPaths 交给 Pi 加载
export function getPiSkillsDir(): string {
  return join(app.getPath('userData'), 'pi-agent', 'skills')
}

// 随应用发布的内置技能目录（位于应用根目录）；启动时登记到配置表，和导入技能一样可在设置页开关
const BUILTIN_SKILL_NAMES = ['textbook-tutor-and-quiz', 'diagnostic-assessment', 'quiz-authoring', 'lecture']

function getBuiltinSkillDir(name: string): string {
  return join(app.getAppPath(), name)
}

// 启动时把内置技能登记进配置表（幂等）：已有同名记录则保留用户设置的开关状态
export function ensureBuiltinSkills(): void {
  const db = getDb()
  const existing = db.select().from(skillConfigs).all()
  for (const name of BUILTIN_SKILL_NAMES) {
    const dir = getBuiltinSkillDir(name)
    if (!existsSync(join(dir, 'SKILL.md'))) continue
    if (existing.some((row) => row.name === name)) continue
    db.insert(skillConfigs)
      .values({ id: randomUUID(), name, dirPath: resolve(dir), enabled: 1, createdAt: Date.now() })
      .run()
  }
}

// 判断配置行是否指向内置技能目录
function isBuiltinDir(name: string, dirPath: string): boolean {
  return resolve(dirPath) === resolve(getBuiltinSkillDir(name))
}

// 指定名字的技能当前是否启用（供讲课规则等直接读文件的场景判断）
export function isSkillEnabled(name: string): boolean {
  const row = getDb().select().from(skillConfigs).all().find((item) => item.name === name)
  return !!row && row.enabled === 1 && existsSync(join(row.dirPath, 'SKILL.md'))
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

// 校验技能目录：必须是存在 SKILL.md 的文件夹（Pi 的技能规范）
function assertValidSkillDir(dirPath: string): void {
  const abs = resolve(dirPath)
  if (!existsSync(abs) || !statSync(abs).isDirectory()) {
    throw new Error('技能目录不存在')
  }
  const skillFile = join(abs, 'SKILL.md')
  if (!existsSync(skillFile)) {
    throw new Error('该目录下没有 SKILL.md，不是有效的技能目录')
  }
  const meta = parseFrontmatter(readFileSync(skillFile, 'utf-8'))
  if (!meta.name || !meta.description) {
    throw new Error('SKILL.md 开头缺少 name 或 description，无法加载为技能')
  }
}

function toDTO(row: typeof skillConfigs.$inferSelect): SkillConfigDTO {
  return {
    id: row.id,
    name: row.name,
    dirPath: row.dirPath,
    enabled: row.enabled === 1,
    builtin: isBuiltinDir(row.name, row.dirPath),
    createdAt: row.createdAt,
  }
}

export function listSkills(): SkillConfigDTO[] {
  return getDb().select().from(skillConfigs).orderBy(asc(skillConfigs.createdAt)).all().map(toDTO)
}

// 仅用于切换启用状态（导入走 importSkillZip，不再支持手填目录）
export function saveSkill(input: SaveSkillInput): SkillConfigDTO {
  const dirPath = resolve(input.dirPath.trim())
  assertValidSkillDir(dirPath)
  const db = getDb()
  const existing = db.select().from(skillConfigs).all()
  const duplicated = existing.find((row) => row.dirPath === dirPath && row.id !== input.id)
  if (duplicated) {
    throw new Error(`该技能目录已配置过（${duplicated.name}）`)
  }
  if (input.id) {
    const row = db.select().from(skillConfigs).where(eq(skillConfigs.id, input.id)).get()
    if (!row) throw new Error('技能配置不存在')
    db.update(skillConfigs)
      .set({ name: input.name.trim(), dirPath, enabled: input.enabled ? 1 : 0 })
      .where(eq(skillConfigs.id, input.id))
      .run()
    return toDTO({ ...row, name: input.name.trim(), dirPath, enabled: input.enabled ? 1 : 0 })
  }
  const row = {
    id: randomUUID(),
    name: input.name.trim(),
    dirPath,
    enabled: input.enabled ? 1 : 0,
    createdAt: Date.now(),
  }
  db.insert(skillConfigs).values(row).run()
  return toDTO(row)
}

// 删除技能：移除配置；内置技能不允许删除（只能关闭）；压缩包导入的目录一并删除文件夹
export function deleteSkill(id: string): void {
  const db = getDb()
  const row = db.select().from(skillConfigs).where(eq(skillConfigs.id, id)).get()
  if (!row) return
  if (isBuiltinDir(row.name, row.dirPath)) {
    throw new Error('内置技能不能删除，只能关闭')
  }
  db.delete(skillConfigs).where(eq(skillConfigs.id, id)).run()
  const root = resolve(getPiSkillsDir())
  const target = resolve(row.dirPath)
  if (target !== root && target.startsWith(root + sep)) {
    rmSync(target, { recursive: true, force: true })
  }
}

// 读取技能目录列表里每个技能的 name/description/路径（用于把技能清单写进系统提示词；不依赖 Pi 的资源加载时机）
export function listSkillSummaries(
  dirs: string[]
): { name: string; description: string; filePath: string }[] {
  const out: { name: string; description: string; filePath: string }[] = []
  for (const dir of dirs) {
    const filePath = join(dir, 'SKILL.md')
    if (!existsSync(filePath)) continue
    const meta = parseFrontmatter(readFileSync(filePath, 'utf-8'))
    if (!meta.name || !meta.description) continue
    out.push({ name: meta.name, description: meta.description, filePath })
  }
  return out
}

// 供 Agent 调用：返回所有启用且目录仍有效的技能目录（配置后下一次模型调用即生效）
export function listEnabledSkillDirs(): string[] {
  return getDb()
    .select()
    .from(skillConfigs)
    .where(eq(skillConfigs.enabled, 1))
    .all()
    .map((row) => row.dirPath)
    .filter((dir) => existsSync(join(dir, 'SKILL.md')))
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

// 压缩包导入技能：解压到临时目录 → 校验 SKILL.md → 复制到 Pi 技能目录/<name> → 登记并启用
export async function importSkillZip(zipPath: string): Promise<SkillConfigDTO> {
  const zip = resolve(zipPath)
  if (!existsSync(zip) || !statSync(zip).isFile()) throw new Error('压缩包不存在')
  if (!/\.zip$/i.test(zip)) throw new Error('只支持 .zip 压缩包')

  const tempDir = join(tmpdir(), `ai-tutor-skill-import-${randomUUID()}`)
  mkdirSync(tempDir, { recursive: true })
  let name = ''
  let targetDir = ''
  try {
    try {
      await extractZip(zip, tempDir)
    } catch {
      throw new Error('压缩包解压失败，请确认是有效的 zip 文件')
    }
    const skillRoot = findSkillRoot(tempDir)
    if (!skillRoot) throw new Error('压缩包里没有找到 SKILL.md')
    const meta = parseFrontmatter(readFileSync(join(skillRoot, 'SKILL.md'), 'utf-8'))
    if (!meta.name || !meta.description) {
      throw new Error('SKILL.md 开头缺少 name 或 description，无法加载为技能')
    }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(meta.name) || meta.name.length > 64) {
      throw new Error('SKILL.md 的 name 只能由小写字母、数字和连字符组成（最长 64 位）')
    }
    name = meta.name
    const skillsRoot = getPiSkillsDir()
    mkdirSync(skillsRoot, { recursive: true })
    targetDir = join(skillsRoot, name)
    rmSync(targetDir, { recursive: true, force: true })
    cpSync(skillRoot, targetDir, { recursive: true })
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }

  const db = getDb()
  const existing = db.select().from(skillConfigs).all().find((row) => row.name === name)
  if (existing) {
    if (isBuiltinDir(existing.name, existing.dirPath)) {
      throw new Error(`与内置技能同名（${name}），请修改 SKILL.md 的 name 后再导入`)
    }
    db.update(skillConfigs)
      .set({ dirPath: targetDir, enabled: 1 })
      .where(eq(skillConfigs.id, existing.id))
      .run()
    return toDTO({ ...existing, dirPath: targetDir, enabled: 1 })
  }
  const row = {
    id: randomUUID(),
    name,
    dirPath: targetDir,
    enabled: 1,
    createdAt: Date.now(),
  }
  db.insert(skillConfigs).values(row).run()
  return toDTO(row)
}
