import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { and, desc, eq } from 'drizzle-orm'
import { getDb } from '../database'
import { learningSessions, workspaces } from '../database/schema'
import { requireAccountId } from './auth'
import { LessonError } from '../agent/client'
import type { WorkspaceDTO } from '@shared/schemas/ipc'

// 工作空间（本地项目目录）统一存放在应用数据目录下，供会话绑定和 agent 工具创建
export const WORKSPACE_NAME_MAX = 60

function workspacesRoot(): string {
  return join(app.getPath('userData'), 'pi-agent', 'workspaces')
}

// 把用户输入的项目名清洗成安全的单级目录名（去掉路径分隔符和非法字符）
function toFolderName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, WORKSPACE_NAME_MAX)
  if (!cleaned) throw new LessonError('UNKNOWN', '项目名称包含非法字符')
  return cleaned
}

function toDTO(row: typeof workspaces.$inferSelect): WorkspaceDTO {
  return { id: row.id, name: row.name, path: row.path, created_at: row.createdAt }
}

// 列出当前账户的全部工作空间（新建的排在前面）
export function listWorkspaces(): WorkspaceDTO[] {
  const ownerId = requireAccountId()
  return getDb()
    .select()
    .from(workspaces)
    .where(eq(workspaces.ownerId, ownerId))
    .orderBy(desc(workspaces.createdAt))
    .all()
    .map(toDTO)
}

// 新建工作空间：在应用数据目录下创建独立项目目录并登记到当前账户
export function createWorkspace(name: string): WorkspaceDTO {
  const ownerId = requireAccountId()
  const trimmed = name.trim()
  if (!trimmed) throw new LessonError('UNKNOWN', '项目名称不能为空')
  if (trimmed.length > WORKSPACE_NAME_MAX) {
    throw new LessonError('UNKNOWN', `项目名称不能超过 ${WORKSPACE_NAME_MAX} 个字`)
  }
  const db = getDb()
  const duplicated = db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.ownerId, ownerId), eq(workspaces.name, trimmed)))
    .get()
  if (duplicated) throw new LessonError('UNKNOWN', '同名工作空间已存在')
  const root = workspacesRoot()
  const path = join(root, toFolderName(trimmed))
  if (existsSync(path)) throw new LessonError('UNKNOWN', '同名项目目录已存在，请换一个名称')
  mkdirSync(root, { recursive: true })
  mkdirSync(path)
  const row = {
    id: randomUUID(),
    ownerId,
    name: trimmed,
    path,
    createdAt: Date.now(),
  }
  db.insert(workspaces).values(row).run()
  return toDTO(row)
}

// 工作空间是否属于当前账户
export function isWorkspaceOwned(workspaceId: string): boolean {
  if (!workspaceId) return false
  const ownerId = requireAccountId()
  const ws = getDb()
    .select({ ownerId: workspaces.ownerId })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .get()
  return Boolean(ws && ws.ownerId === ownerId)
}

// 为会话绑定工作空间；workspaceId 为空串表示「不在项目中工作」
export function setSessionWorkspace(sessionId: string, workspaceId: string): void {
  const ownerId = requireAccountId()
  const session = getDb()
    .select({ ownerId: learningSessions.ownerId })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  if (!session || session.ownerId !== ownerId) {
    throw new LessonError('UNKNOWN', '会话不存在或无权访问')
  }
  if (workspaceId) {
    const ws = getDb()
      .select({ ownerId: workspaces.ownerId })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .get()
    if (!ws || ws.ownerId !== ownerId) throw new LessonError('UNKNOWN', '工作空间不存在')
  }
  getDb()
    .update(learningSessions)
    .set({ workspaceId })
    .where(and(eq(learningSessions.id, sessionId), eq(learningSessions.ownerId, ownerId)))
    .run()
}

// 解析会话的工作目录：未绑定或目录已不存在时返回 null，由调用方回落到默认工作区
export function resolveSessionWorkspacePath(sessionId: string): string | null {
  const ownerId = requireAccountId()
  const session = getDb()
    .select({ ownerId: learningSessions.ownerId, workspaceId: learningSessions.workspaceId })
    .from(learningSessions)
    .where(eq(learningSessions.id, sessionId))
    .get()
  if (!session || session.ownerId !== ownerId || !session.workspaceId) return null
  const ws = getDb()
    .select({ path: workspaces.path })
    .from(workspaces)
    .where(and(eq(workspaces.id, session.workspaceId), eq(workspaces.ownerId, ownerId)))
    .get()
  if (!ws || !ws.path || !existsSync(ws.path)) return null
  return ws.path
}
