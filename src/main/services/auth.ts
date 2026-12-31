import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { and, eq } from 'drizzle-orm'
import { getDb } from '../database'
import {
  accounts,
  appSettings,
  artifacts,
  chatImages,
  chatMessages,
  learningSessions,
  sessionArtifacts,
  skillConfigs,
} from '../database/schema'
import type { AccountDTO } from '@shared/schemas/ipc'
import { ensureBuiltinSkills } from './builtinSkills'

const SETTINGS_ROW_ID = 1
const DEFAULT_USERNAME = 'niko'
const DEFAULT_PASSWORD = '123456'

// 当前登录会话的 Agent WebSocket 访问令牌：登录时签发，退出登录时作废
let wsToken = ''

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 32).toString('hex')
}

function toAccountDTO(row: typeof accounts.$inferSelect): AccountDTO {
  return { id: row.id, username: row.username, created_at: row.createdAt }
}

function insertAccount(username: string, password: string): AccountDTO {
  const salt = randomBytes(16).toString('hex')
  const id = randomUUID()
  const now = Date.now()
  getDb()
    .insert(accounts)
    .values({
      id,
      username,
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      createdAt: now,
    })
    .run()
  return { id, username, created_at: now }
}

function readCurrentAccountId(): string {
  const row = getDb().select().from(appSettings).where(eq(appSettings.id, SETTINGS_ROW_ID)).get()
  return row?.currentAccountId ?? ''
}

function writeCurrentAccountId(accountId: string): void {
  getDb()
    .insert(appSettings)
    .values({ id: SETTINGS_ROW_ID, currentAccountId: accountId })
    .onConflictDoUpdate({ target: appSettings.id, set: { currentAccountId: accountId } })
    .run()
}

// 首次启动自动创建默认账号 niko / 123456，并把历史无归属数据回填给 niko；旧版本的默认账号 root 迁移为 niko
export function ensureDefaultAccount(): void {
  const db = getDb()
  const existing = db.select().from(accounts).all()
  const legacyRoot = existing.find((a) => a.username === 'root')
  if (legacyRoot && !existing.some((a) => a.username === DEFAULT_USERNAME)) {
    db.update(accounts).set({ username: DEFAULT_USERNAME }).where(eq(accounts.id, legacyRoot.id)).run()
  }
  const current = db.select().from(accounts).all()
  let rootId: string
  if (current.length === 0) {
    rootId = insertAccount(DEFAULT_USERNAME, DEFAULT_PASSWORD).id
  } else {
    rootId = current.find((a) => a.username === DEFAULT_USERNAME)?.id ?? current[0].id
  }
  db.update(artifacts).set({ ownerId: rootId }).where(eq(artifacts.ownerId, '')).run()
  db.update(learningSessions).set({ ownerId: rootId }).where(eq(learningSessions.ownerId, '')).run()
  db.update(skillConfigs).set({ ownerId: rootId }).where(eq(skillConfigs.ownerId, '')).run()
}

export function getCurrentAccount(): AccountDTO | null {
  const accountId = readCurrentAccountId()
  if (!accountId) return null
  const row = getDb().select().from(accounts).where(eq(accounts.id, accountId)).get()
  return row ? toAccountDTO(row) : null
}

export function requireAccountId(): string {
  const account = getCurrentAccount()
  if (!account) {
    throw new Error('请先登录')
  }
  return account.id
}

export function getWsToken(): string {
  // 已记住登录状态但还没签发令牌（如刚启动应用）时补发一个
  if (!wsToken && getCurrentAccount()) {
    wsToken = randomUUID()
  }
  return wsToken
}

export function verifyWsToken(token: string): boolean {
  if (!token || !wsToken) return false
  return token === wsToken && Boolean(getCurrentAccount())
}

export function login(username: string, password: string): AccountDTO {
  const name = username.trim()
  const row = getDb().select().from(accounts).where(eq(accounts.username, name)).get()
  if (!row) {
    throw new Error('账号或密码不正确')
  }
  const expected = Buffer.from(row.passwordHash, 'hex')
  const actual = Buffer.from(hashPassword(password, row.passwordSalt), 'hex')
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new Error('账号或密码不正确')
  }
  writeCurrentAccountId(row.id)
  // 每次登录轮换令牌，旧连接立即失效
  wsToken = randomUUID()
  return toAccountDTO(row)
}

export function logout(): void {
  writeCurrentAccountId('')
  wsToken = ''
}

export function listAccounts(): AccountDTO[] {
  return getDb()
    .select()
    .from(accounts)
    .all()
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(toAccountDTO)
}

export function createAccount(username: string, password: string): AccountDTO {
  const name = username.trim()
  if (!name || name.length > 10) {
    throw new Error('用户名长度需为 1 到 10 个字')
  }
  const exists = getDb().select().from(accounts).where(eq(accounts.username, name)).get()
  if (exists) {
    throw new Error('账号已存在，请换一个用户名')
  }
  const account = insertAccount(name, password)
  // 新账户直接内置系统技能（skill-installer / mcp-installer）
  ensureBuiltinSkills(account.id)
  return account
}

// 删除账户：禁止删除默认账号 niko 与当前登录账户，同时清理该账户的全部本地数据与音频缓存
export function deleteAccount(accountId: string): void {
  const row = getDb().select().from(accounts).where(eq(accounts.id, accountId)).get()
  if (!row) {
    throw new Error('账号不存在')
  }
  if (row.username === DEFAULT_USERNAME) {
    throw new Error('默认管理员账号 niko 不允许删除')
  }
  if (row.id === readCurrentAccountId()) {
    throw new Error('不能删除当前登录的账号')
  }
  const db = getDb()
  const ownedSessions = db
    .select({ id: learningSessions.id })
    .from(learningSessions)
    .where(eq(learningSessions.ownerId, accountId))
    .all()
  for (const session of ownedSessions) {
    db.delete(sessionArtifacts).where(eq(sessionArtifacts.sessionId, session.id)).run()
    db.delete(chatImages).where(eq(chatImages.sessionId, session.id)).run()
    db.delete(chatMessages).where(eq(chatMessages.sessionId, session.id)).run()
  }
  db.delete(learningSessions).where(eq(learningSessions.ownerId, accountId)).run()
  const ownedArtifacts = db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(eq(artifacts.ownerId, accountId))
    .all()
  for (const artifact of ownedArtifacts) {
    try {
      rmSync(join(app.getPath('userData'), 'audio-cache', artifact.id), {
        recursive: true,
        force: true,
      })
    } catch {
      // 清理音频缓存失败不影响账户删除
    }
  }
  db.delete(artifacts).where(eq(artifacts.ownerId, accountId)).run()
  db.delete(skillConfigs).where(eq(skillConfigs.ownerId, accountId)).run()
  db.delete(accounts).where(and(eq(accounts.id, accountId), eq(accounts.username, row.username))).run()
}
