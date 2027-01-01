import { randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { and, desc, eq, sql } from 'drizzle-orm'
import { getDb } from '../database'
import { learningSessions, workspaces } from '../database/schema'
import { requireAccountId } from './auth'
import { LessonError } from '../agent/client'
import type { WorkspaceDTO } from '@shared/schemas/ipc'

// 工作空间（本地项目目录）：直接绑定机器上已有的文件夹，不自动创建目录
export const WORKSPACE_NAME_MAX = 60
// 单账户最多保留的项目数
export const WORKSPACE_LIMIT = 10

function toDTO(row: typeof workspaces.$inferSelect): WorkspaceDTO {
  return { id: row.id, name: row.name, path: row.path, created_at: row.createdAt }
}

// 列出当前账户最新使用的项目（按最近使用时间倒序，最多返回 WORKSPACE_LIMIT 条）
export function listWorkspaces(): WorkspaceDTO[] {
  const ownerId = requireAccountId()
  return getDb()
    .select()
    .from(workspaces)
    .where(eq(workspaces.ownerId, ownerId))
    .orderBy(desc(workspaces.lastUsedAt), desc(workspaces.createdAt))
    .limit(WORKSPACE_LIMIT)
    .all()
    .map(toDTO)
}

// 基于机器上已存在的文件夹新建工作空间：校验目录存在且未被本账户占用
export function createWorkspace(name: string, folderPath: string): WorkspaceDTO {
  const ownerId = requireAccountId()
  const trimmed = name.trim()
  if (!trimmed) throw new LessonError('UNKNOWN', '项目名称不能为空')
  if (trimmed.length > WORKSPACE_NAME_MAX) {
    throw new LessonError('UNKNOWN', `项目名称不能超过 ${WORKSPACE_NAME_MAX} 个字`)
  }
  if (!folderPath.trim()) throw new LessonError('UNKNOWN', '请选择已有的项目文件夹')
  const targetPath = resolve(folderPath.trim())
  let isDirectory = false
  try {
    isDirectory = existsSync(targetPath) && statSync(targetPath).isDirectory()
  } catch {
    isDirectory = false
  }
  if (!isDirectory) throw new LessonError('UNKNOWN', '所选文件夹不存在或不是目录')
  const db = getDb()
  // 上限在创建时强制校验，不静默淘汰用户已有项目
  const total = db
    .select({ total: sql<number>`count(*)` })
    .from(workspaces)
    .where(eq(workspaces.ownerId, ownerId))
    .get()?.total ?? 0
  if (total >= WORKSPACE_LIMIT) {
    throw new LessonError('UNKNOWN', '最多保留 10 个项目，请先删除不用的项目')
  }
  const duplicatedName = db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.ownerId, ownerId), eq(workspaces.name, trimmed)))
    .get()
  if (duplicatedName) throw new LessonError('UNKNOWN', '同名工作空间已存在')
  const duplicatedPath = db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.ownerId, ownerId), eq(workspaces.path, targetPath)))
    .get()
  if (duplicatedPath) throw new LessonError('UNKNOWN', '该文件夹已作为项目使用')
  const now = Date.now()
  const row = {
    id: randomUUID(),
    ownerId,
    name: trimmed,
    path: targetPath,
    createdAt: now,
    lastUsedAt: now,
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
  // 选中即视为使用，刷新该项目的最近使用时间
  if (workspaceId) {
    getDb()
      .update(workspaces)
      .set({ lastUsedAt: Date.now() })
      .where(and(eq(workspaces.id, workspaceId), eq(workspaces.ownerId, ownerId)))
      .run()
  }
}

// 删除项目记录（不删磁盘文件夹）：同事务内先解绑会话为未分类，再删除记录
export function deleteWorkspace(workspaceId: string): void {
  const ownerId = requireAccountId()
  const db = getDb()
  const ws = db
    .select({ ownerId: workspaces.ownerId })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .get()
  if (!ws || ws.ownerId !== ownerId) {
    throw new LessonError('UNKNOWN', '工作空间不存在或无权访问')
  }
  db.transaction((tx) => {
    tx.update(learningSessions)
      .set({ workspaceId: '' })
      .where(
        and(eq(learningSessions.workspaceId, workspaceId), eq(learningSessions.ownerId, ownerId))
      )
      .run()
    tx.delete(workspaces)
      .where(and(eq(workspaces.id, workspaceId), eq(workspaces.ownerId, ownerId)))
      .run()
  })
}

// 校验新路径是机器上已存在的目录：与 createWorkspace 的文件夹校验保持一致
function resolveExistingDirectory(folderPath: string): string {
  const trimmed = folderPath.trim()
  const targetPath = resolve(trimmed)
  let isDirectory = false
  try {
    isDirectory = Boolean(trimmed) && existsSync(targetPath) && statSync(targetPath).isDirectory()
  } catch {
    isDirectory = false
  }
  if (!isDirectory) throw new LessonError('UNKNOWN', '所选文件夹不存在或不是目录')
  return targetPath
}

// 按工作空间 id 或项目名称（精确匹配，先按 id 再按 name）查当前账户的项目
export function findWorkspace(key: string): { id: string; name: string; path: string } | null {
  const ownerId = requireAccountId()
  const trimmed = key.trim()
  if (!trimmed) return null
  const db = getDb()
  const byId = db
    .select({ id: workspaces.id, name: workspaces.name, path: workspaces.path })
    .from(workspaces)
    .where(and(eq(workspaces.id, trimmed), eq(workspaces.ownerId, ownerId)))
    .get()
  if (byId) return byId
  const byName = db
    .select({ id: workspaces.id, name: workspaces.name, path: workspaces.path })
    .from(workspaces)
    .where(and(eq(workspaces.name, trimmed), eq(workspaces.ownerId, ownerId)))
    .get()
  return byName ?? null
}

// 重定位工作空间：只改记录里的路径，不搬动磁盘文件，也不校验新旧路径是否相同
export function relocateWorkspace(key: string, newPath: string): WorkspaceDTO {
  const ownerId = requireAccountId()
  const target = findWorkspace(key)
  if (!target) throw new LessonError('UNKNOWN', '工作空间不存在或无权访问')
  const targetPath = resolveExistingDirectory(newPath)
  const db = getDb()
  // 同一账户下同一路径只能对应一个项目（允许该路径本来就是本项目自己的记录）
  const occupied = db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.ownerId, ownerId), eq(workspaces.path, targetPath)))
    .get()
  if (occupied && occupied.id !== target.id) {
    throw new LessonError('UNKNOWN', '该文件夹已被其它项目使用')
  }
  db.update(workspaces)
    .set({ path: targetPath })
    .where(and(eq(workspaces.id, target.id), eq(workspaces.ownerId, ownerId)))
    .run()
  const updated = db
    .select()
    .from(workspaces)
    .where(and(eq(workspaces.id, target.id), eq(workspaces.ownerId, ownerId)))
    .get()
  if (!updated) throw new LessonError('UNKNOWN', '工作空间不存在或无权访问')
  return toDTO(updated)
}

// 解析会话的工作目录：返回记录中的项目路径，不校验磁盘存在性
// 未绑定 / 非本账户 / 记录已被删除时返回 null，由调用方回落到默认工作区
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
  if (!ws || !ws.path) return null
  return ws.path
}
