import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { asc, eq } from 'drizzle-orm'
import { getDb } from '../database'
import { skillConfigs } from '../database/schema'
import type { SaveSkillInput, SkillConfigDTO } from '@shared/schemas/settings.schema'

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
    throw new Error('技能目录不存在，请填写本机上的文件夹路径')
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
    createdAt: row.createdAt,
  }
}

export function listSkills(): SkillConfigDTO[] {
  return getDb().select().from(skillConfigs).orderBy(asc(skillConfigs.createdAt)).all().map(toDTO)
}

export function saveSkill(input: SaveSkillInput): SkillConfigDTO {
  const dirPath = resolve(input.dirPath.trim())
  assertValidSkillDir(dirPath)
  const db = getDb()
  const existing = db.select().from(skillConfigs).all()
  // 同一目录只允许配置一次，避免重复加载同名技能
  const duplicated = existing.find(
    (row) => row.dirPath === dirPath && row.id !== input.id
  )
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

export function deleteSkill(id: string): void {
  getDb().delete(skillConfigs).where(eq(skillConfigs.id, id)).run()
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
