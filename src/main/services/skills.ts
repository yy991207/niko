import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, posix, relative, resolve } from 'node:path'
import AdmZip from 'adm-zip'
import { and, asc, eq } from 'drizzle-orm'
import { getDb } from '../database'
import { skillConfigs } from '../database/schema'
import { requireAccountId } from './auth'
import { BUILTIN_SKILL_NAMES } from './builtinSkills'
import { getPiDirs } from '../agent/client'
import type { SkillDTO } from '@shared/schemas/settings.schema'

export { ensureBuiltinSkills } from './builtinSkills'

// 技能文件集合：相对路径（统一用 /，以 SKILL.md 或根 .md 为根）-> 文本内容
type SkillFiles = Record<string, string>

interface SkillFrontmatter {
  name: string
  description: string
  disableModelInvocation: boolean
}

interface ParsedSkill {
  name: string
  description: string
  files: SkillFiles
}

interface ZipFileEntry {
  path: string
  text: string
}

const MAX_FILE_SIZE = 2 * 1024 * 1024
const MAX_TOTAL_SIZE = 10 * 1024 * 1024
const MAX_FILE_COUNT = 200
const MAX_NAME_LENGTH = 64
const MAX_DESCRIPTION_LENGTH = 1024
const MAX_BASE64_SIZE = 20 * 1024 * 1024

// 允许的文本/常见 skill 文件后缀（不含可执行文件与二进制资源）
const ALLOWED_EXTENSIONS = new Set([
  '.md',
  '.markdown',
  '.txt',
  '.json',
  '.yaml',
  '.yml',
  '.toml',
  '.csv',
  '.tsv',
  '.xml',
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.sh',
  '.sql',
  '.svg',
  '.gitignore',
  '.gitkeep',
])

// zip 里的 unix 符号链接由外部属性高位标识（0o120000）
const UNIX_SYMLINK_MODE = 0o120000
const UNIX_FILE_TYPE_MASK = 0o170000

function parseFiles(raw: string): SkillFiles {
  try {
    const parsed: unknown = JSON.parse(raw || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: SkillFiles = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string') out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

function toDTO(row: typeof skillConfigs.$inferSelect): SkillDTO {
  const files = parseFiles(row.files)
  return {
    id: row.id,
    name: row.name,
    description: extractDescription(files),
    enabled: row.enabled === 1,
    builtin: row.builtin === 1,
    fileCount: Object.keys(files).length,
    createdAt: row.createdAt,
  }
}

// 物化时为缺少 name 的 SKILL.md 补上 name：Pi 在 name 缺省时取父目录名，
// 而物化目录带 id 后缀会污染技能名，因此把导入时确定的 name 写回 frontmatter
function withSkillName(files: SkillFiles, name: string): SkillFiles {
  const skillMd = files['SKILL.md']
  if (typeof skillMd !== 'string') return files
  const meta = parseSkillFrontmatter(skillMd)
  if (meta.name) return files
  const normalized = skillMd.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lineEnd = normalized.indexOf('\n')
  if (!normalized.startsWith('---\n') || lineEnd < 0) return files
  const closeIdx = normalized.indexOf('\n---', 4)
  if (closeIdx < 0) return files
  return {
    ...files,
    'SKILL.md': `---\nname: ${name}\n${normalized.slice(4, closeIdx).trimStart()}${normalized.slice(closeIdx)}`,
  }
}

// 从 SKILL.md 或根 .md 读取 description（与导入时一致的简单 frontmatter 解析）
function extractDescription(files: SkillFiles): string {
  const skillMd = files['SKILL.md']
  if (typeof skillMd === 'string') return parseSkillFrontmatter(skillMd).description
  const rootMd = Object.keys(files).find((key) => !key.includes('/') && key.endsWith('.md'))
  return rootMd ? parseSkillFrontmatter(files[rootMd]).description : ''
}

// 手写简单 YAML frontmatter 解析：支持 key: value、单/双引号与 > / | 块标量，
// 以及 disable-model-invocation 布尔值；不用额外依赖，覆盖 Agent Skills 规范常用写法
function parseSkillFrontmatter(raw: string): SkillFrontmatter {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!normalized.startsWith('---\n') && !normalized.startsWith('---\r')) {
    return { name: '', description: '', disableModelInvocation: false }
  }
  const lines = normalized.split('\n')
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
  if (end < 0) return { name: '', description: '', disableModelInvocation: false }

  const fields: Record<string, string> = {}
  for (let i = 1; i < end; i++) {
    const line = lines[i]
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line)
    if (!match) continue
    const key = match[1].toLowerCase()
    let value = match[2].trim()
    // 块标量：> 折叠换行，| 保留换行
    if (value === '>' || value === '|' || value === '>-' || value === '|-' || value === '>+' || value === '|+') {
      const style = value[0]
      const block: string[] = []
      while (i + 1 < end && /^\s/.test(lines[i + 1])) {
        i++
        block.push(lines[i])
      }
      const indent = block.length
        ? Math.min(...block.filter((line) => line.trim()).map((line) => line.match(/^\s*/)?.[0].length ?? 0))
        : 0
      const unindented = block.map((line) => line.slice(indent))
      const joined = style === '>' ? unindented.map((line) => line.trim()).join(' ').trim() : unindented.join('\n').trim()
      fields[key] = value.endsWith('-') ? joined : `${joined}\n`
      continue
    }
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
      if (value.startsWith('"')) {
        value = value.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      }
    } else {
      // 行内注释（仅在空白之后出现 # 时视为注释）
      value = value.replace(/\s+#.*$/, '').trim()
    }
    fields[key] = value
  }

  return {
    name: fields['name'] ?? '',
    description: (fields['description'] ?? '').trim(),
    disableModelInvocation: ['true', 'yes', '1'].includes((fields['disable-model-invocation'] ?? '').toLowerCase()),
  }
}

// 清洗 skill name：按 Pi 规范规范化为小写连字符，去掉首尾连字符与重复连字符，最长 64
function normalizeSkillName(raw: string, fallback: string): string {
  const source = raw.trim() || fallback
  const normalized = source
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MAX_NAME_LENGTH)
    .replace(/-+$/g, '')
  if (!normalized) throw new Error(`技能名称无法规范化：${source}`)
  return normalized
}

// 校验 zip 条目路径并读取文本内容（全部在内存完成，不落临时文件）
function readZipFiles(base64: string): ZipFileEntry[] {
  const clean = base64.replace(/^data:[^,]*,/, '').replace(/\s+/g, '')
  if (!clean || clean.length > MAX_BASE64_SIZE) {
    throw new Error('压缩包内容为空或超过大小限制')
  }
  let buffer: Buffer
  try {
    buffer = Buffer.from(clean, 'base64')
  } catch {
    throw new Error('压缩包 base64 解码失败')
  }
  if (buffer.length === 0 || buffer.length > MAX_TOTAL_SIZE) {
    throw new Error('压缩包为空或超过 10MB 限制')
  }
  let zip: AdmZip
  try {
    zip = new AdmZip(buffer)
  } catch {
    throw new Error('压缩包解析失败，请确认是有效的 zip 文件')
  }

  const entries = zip.getEntries()
  if (entries.length > MAX_FILE_COUNT) {
    throw new Error(`压缩包文件数超过 ${MAX_FILE_COUNT} 个限制`)
  }
  const files: ZipFileEntry[] = []
  let totalSize = 0
  for (const entry of entries) {
    const rawName = entry.entryName.replace(/\\/g, '/')
    if (!rawName || rawName.startsWith('/') || /^[A-Za-z]:/.test(rawName) || rawName.includes('\0')) {
      throw new Error(`压缩包包含非法路径：${rawName}`)
    }
    // 检查 unix 符号链接（外部属性高 16 位为文件模式，低 16 位为 DOS 属性）
    const unixMode = (entry.header.attr >>> 16) & 0xffff
    if ((unixMode & UNIX_FILE_TYPE_MASK) === UNIX_SYMLINK_MODE) {
      throw new Error(`压缩包不允许包含符号链接：${rawName}`)
    }
    const segments = rawName.split('/')
    if (segments.some((seg) => seg === '..')) {
      throw new Error(`压缩包包含路径穿越：${rawName}`)
    }
    if (entry.isDirectory || rawName.endsWith('/')) continue
    // 跳过 macOS 打包产生的元数据目录
    if (segments.includes('__MACOSX') || segments.includes('.DS_Store')) continue

    const size = entry.header.size
    if (size > MAX_FILE_SIZE) throw new Error(`文件超过 2MB 限制：${rawName}`)
    totalSize += size
    if (totalSize > MAX_TOTAL_SIZE) throw new Error('压缩包解压后总大小超过 10MB 限制')

    const fileName = segments[segments.length - 1]
    const ext = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.')).toLowerCase() : ''
    if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_EXTENSIONS.has(fileName.toLowerCase())) {
      throw new Error(`不支持的文件类型：${rawName}（仅允许文本与常见 skill 文件）`)
    }
    const data = zip.readFile(entry)
    if (!data) throw new Error(`压缩包文件读取失败：${rawName}`)
    if (data.includes(0)) throw new Error(`压缩包包含二进制文件：${rawName}`)
    files.push({ path: rawName.replace(/^\.\//, ''), text: data.toString('utf-8') })
    if (files.length > MAX_FILE_COUNT) {
      throw new Error(`压缩包文件数超过 ${MAX_FILE_COUNT} 个限制`)
    }
  }
  return files
}

// 从解压出的文件里发现 skill：优先任意目录下的 SKILL.md（精确大小写），
// 以所在目录为根收拢该目录所有文件；否则仅根目录 .md 且带 description 也可导入
function discoverSkills(files: ZipFileEntry[]): ParsedSkill[] {
  const skillMds = files.filter((file) => posix.basename(file.path) === 'SKILL.md')
  const skills: ParsedSkill[] = []
  if (skillMds.length > 0) {
    const roots = new Set(skillMds.map((file) => posix.dirname(file.path)))
    for (const root of roots) {
      const prefix = root === '.' ? '' : `${root}/`
      const skillFiles: SkillFiles = {}
      for (const file of files) {
        if (prefix && !file.path.startsWith(prefix)) continue
        const rel = prefix ? file.path.slice(prefix.length) : file.path
        if (!rel) continue
        skillFiles[rel] = file.text
      }
      const meta = parseSkillFrontmatter(skillFiles['SKILL.md'] ?? '')
      if (!meta.description || meta.description.length > MAX_DESCRIPTION_LENGTH) {
        throw new Error(`${root === '.' ? 'SKILL.md' : root + '/SKILL.md'} 缺少有效的 description（必填且不超过 1024 字符）`)
      }
      const fallback = root === '.' ? '' : posix.basename(root)
      const name = normalizeSkillName(meta.name, fallback)
      skills.push({ name, description: meta.description, files: skillFiles })
    }
    return dedupeSkillNames(skills)
  }

  // 无 SKILL.md 时，仅把根目录带 description 的 .md 视为可导入 skill
  for (const file of files) {
    if (file.path.includes('/') || !file.path.endsWith('.md')) continue
    const meta = parseSkillFrontmatter(file.text)
    if (!meta.description || meta.description.length > MAX_DESCRIPTION_LENGTH) continue
    const fallback = posix.basename(file.path, '.md')
    const name = normalizeSkillName(meta.name, fallback)
    skills.push({ name, description: meta.description, files: { [file.path]: file.text } })
  }
  if (skills.length === 0) {
    throw new Error('压缩包里没有找到带 description 的 SKILL.md 或根目录 .md 技能文件')
  }
  return dedupeSkillNames(skills)
}

// 同一 zip 内规范化后重名时追加序号后缀，避免 Pi 加载碰撞与导入失败
function dedupeSkillNames(skills: ParsedSkill[]): ParsedSkill[] {
  const used = new Set<string>()
  return skills.map((skill) => {
    let name = skill.name
    let suffix = 2
    while (used.has(name)) {
      const tail = `-${suffix++}`
      name = `${skill.name.slice(0, MAX_NAME_LENGTH - tail.length)}${tail}`
    }
    used.add(name)
    return { ...skill, name }
  })
}

function ownedSkills(ownerId: string): (typeof skillConfigs.$inferSelect)[] {
  return getDb()
    .select()
    .from(skillConfigs)
    .where(eq(skillConfigs.ownerId, ownerId))
    .orderBy(asc(skillConfigs.createdAt))
    .all()
}

export function listSkills(): SkillDTO[] {
  return ownedSkills(requireAccountId()).map(toDTO)
}

export function getSkillFiles(id: string): Record<string, string> {
  const ownerId = requireAccountId()
  const row = getDb()
    .select({ files: skillConfigs.files })
    .from(skillConfigs)
    .where(and(eq(skillConfigs.id, id), eq(skillConfigs.ownerId, ownerId)))
    .get()
  if (!row) throw new Error('技能配置不存在')
  return parseFiles(row.files)
}

// 保存技能中某个文件的正文，仅允许已存在的相对路径，防止写入越界文件
export function saveSkillFile(id: string, relPath: string, content: string): void {
  if (content.length > MAX_FILE_SIZE) throw new Error(`文件超过 ${MAX_FILE_SIZE / 1024 / 1024}MB 限制`)
  const ownerId = requireAccountId()
  const db = getDb()
  const row = db
    .select({ files: skillConfigs.files, builtin: skillConfigs.builtin })
    .from(skillConfigs)
    .where(and(eq(skillConfigs.id, id), eq(skillConfigs.ownerId, ownerId)))
    .get()
  if (!row) throw new Error('技能配置不存在')
  if (row.builtin === 1) throw new Error('内置技能不可编辑')
  const files = parseFiles(row.files)
  const safePath = safeRelativePath(relPath)
  if (!Object.hasOwn(files, safePath)) throw new Error(`技能文件不存在：${relPath}`)
  files[safePath] = content
  db.update(skillConfigs)
    .set({ files: JSON.stringify(files) })
    .where(and(eq(skillConfigs.id, id), eq(skillConfigs.ownerId, ownerId)))
    .run()
}

export function setSkillEnabled(id: string, enabled: boolean): void {
  const ownerId = requireAccountId()
  const result = getDb()
    .update(skillConfigs)
    .set({ enabled: enabled ? 1 : 0 })
    .where(and(eq(skillConfigs.id, id), eq(skillConfigs.ownerId, ownerId)))
    .run()
  if (result.changes === 0) throw new Error('技能配置不存在')
}

export function deleteSkill(id: string): void {
  const ownerId = requireAccountId()
  const db = getDb()
  const row = db
    .select({ builtin: skillConfigs.builtin })
    .from(skillConfigs)
    .where(and(eq(skillConfigs.id, id), eq(skillConfigs.ownerId, ownerId)))
    .get()
  if (!row) throw new Error('技能配置不存在')
  if (row.builtin === 1) throw new Error('内置技能不可删除')
  db.delete(skillConfigs)
    .where(and(eq(skillConfigs.id, id), eq(skillConfigs.ownerId, ownerId)))
    .run()
}

// 导入 zip 里的全部技能：内容存 SQLite，files 的 key 以 SKILL.md 所在目录为根
export function importSkillZip(base64: string, fileName?: string): SkillDTO[] {
  const ownerId = requireAccountId()
  const files = readZipFiles(base64)
  const skills = discoverSkills(files)
  // 与内置技能同名直接拒绝整包导入，避免覆盖内置技能；校验通过前不写入任何行
  for (const skill of skills) {
    if (BUILTIN_SKILL_NAMES.has(skill.name)) {
      throw new Error(`技能名与内置技能冲突：${skill.name}`)
    }
  }
  const db = getDb()
  const now = Date.now()
  const created: (typeof skillConfigs.$inferSelect)[] = []
  for (const skill of skills) {
    const row = {
      id: randomUUID(),
      ownerId,
      name: skill.name,
      dirPath: '',
      enabled: 1,
      builtin: 0,
      files: JSON.stringify(skill.files),
      createdAt: now,
    }
    db.insert(skillConfigs).values(row).run()
    created.push(row)
  }
  return created.map(toDTO)
}

// agent 下载技能的约定导入目录：取系统用户主目录下的固定位置；读取前不主动创建（由 agent 自行 mkdir -p）
export function getSkillImportDir(): string {
  return join(homedir(), '.ai-tutor', 'skill-imports')
}

export interface SkillInstallResult {
  installed: { name: string; updated: boolean }[]
  failed: { name?: string; error: string }[]
}

// 供 agent 工具调用：从本机导入目录里的 zip 安装技能到当前账户；
// 当前账户已有同名非内置技能则更新 files（保留 id 与开关），与内置技能同名则记入 failed
export function installSkillZipFromPath(zipPath: string): SkillInstallResult {
  if (typeof zipPath !== 'string' || !zipPath.trim()) {
    throw new Error('zipPath 必须是非空的 zip 文件绝对路径')
  }
  if (!isAbsolute(zipPath)) throw new Error('zipPath 必须是绝对路径')
  const resolved = resolve(zipPath)
  const importDir = resolve(getSkillImportDir())
  // 用相对路径判断归属：既防 .. 越界，也避免前缀相同的兄弟目录（如 skill-imports-xxx）绕过
  const rel = relative(importDir, resolved)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`zipPath 必须位于导入目录 ${getSkillImportDir()} 之内`)
  }
  let stat: ReturnType<typeof statSync>
  try {
    stat = statSync(resolved)
  } catch {
    throw new Error(`压缩包不存在：${resolved}`)
  }
  if (!stat.isFile()) throw new Error(`不是有效的压缩包文件：${resolved}`)
  if (stat.size > MAX_BASE64_SIZE) throw new Error('压缩包不能超过 20MB')
  let base64: string
  try {
    base64 = readFileSync(resolved).toString('base64')
  } catch (err) {
    throw new Error(`读取压缩包失败：${err instanceof Error ? err.message : '未知错误'}`)
  }
  const files = readZipFiles(base64)
  const skills = discoverSkills(files)
  const ownerId = requireAccountId()
  const db = getDb()
  const installed: { name: string; updated: boolean }[] = []
  const failed: { name?: string; error: string }[] = []
  for (const skill of skills) {
    const conflictMessage = `技能名与内置技能冲突：${skill.name}`
    if (BUILTIN_SKILL_NAMES.has(skill.name)) {
      failed.push({ name: skill.name, error: conflictMessage })
      continue
    }
    const existing = db
      .select({ id: skillConfigs.id, builtin: skillConfigs.builtin })
      .from(skillConfigs)
      .where(and(eq(skillConfigs.ownerId, ownerId), eq(skillConfigs.name, skill.name)))
      .get()
    if (existing) {
      if (existing.builtin === 1) {
        failed.push({ name: skill.name, error: conflictMessage })
        continue
      }
      db.update(skillConfigs)
        .set({ files: JSON.stringify(skill.files) })
        .where(eq(skillConfigs.id, existing.id))
        .run()
      installed.push({ name: skill.name, updated: true })
      continue
    }
    db.insert(skillConfigs)
      .values({
        id: randomUUID(),
        ownerId,
        name: skill.name,
        dirPath: '',
        enabled: 1,
        builtin: 0,
        files: JSON.stringify(skill.files),
        createdAt: Date.now(),
      })
      .run()
    installed.push({ name: skill.name, updated: false })
  }
  return { installed, failed }
}

// 路径归一化防穿越：只允许相对路径且不含 .. / 绝对路径
function safeRelativePath(rel: string): string {
  const normalized = posix.normalize(rel.replace(/\\/g, '/'))
  if (!normalized || normalized === '.' || normalized.startsWith('/') || normalized.startsWith('../') || normalized.includes('\0')) {
    throw new Error(`技能文件路径非法：${rel}`)
  }
  return normalized
}

// 按当前账户把启用的技能物化到 agentDir/skills/<ownerId>/<skillName>/，
// 返回每个 skill 根目录绝对路径供 Pi additionalSkillPaths 使用；每次重建避免旧文件残留
export function materializeEnabledSkills(): string[] {
  const ownerId = requireAccountId()
  const skillsDir = join(getPiDirs().agentDir, 'skills')
  const ownerDir = join(skillsDir, ownerId)
  rmSync(ownerDir, { recursive: true, force: true })
  mkdirSync(ownerDir, { recursive: true })

  const rows = ownedSkills(ownerId).filter((row) => row.enabled === 1)
  const dirs: string[] = []
  for (const row of rows) {
    const files = withSkillName(parseFiles(row.files), row.name)
    if (!Object.keys(files).length) continue
    // ownerId 是 UUID，直接作目录名安全；附加 id 后缀避免不同技能重名导致目录互相覆盖
    const targetDir = join(ownerDir, `${row.name}-${row.id}`)
    mkdirSync(targetDir, { recursive: true })
    for (const [rel, content] of Object.entries(files)) {
      const full = join(targetDir, safeRelativePath(rel))
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, content, 'utf-8')
    }
    dirs.push(targetDir)
  }
  return dirs
}

// 基于当前账户启用技能的 id/name/files 生成签名，供 ensureChatSession 判断是否需要重建会话
export function getEnabledSkillsSignature(): string {
  const ownerId = requireAccountId()
  const rows = ownedSkills(ownerId)
    .filter((row) => row.enabled === 1)
    .map((row) => ({ id: row.id, name: row.name, files: parseFiles(row.files) }))
  return createHash('sha1').update(JSON.stringify(rows)).digest('hex')
}
