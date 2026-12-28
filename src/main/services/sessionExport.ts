import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, dialog } from 'electron'
import { getRawDb } from '../database'
import { isSessionOwned } from './library'

export interface SessionExportResult {
  success: boolean
  path?: string
  message?: string
}

// 单条 SQL 拼出整份会话记录（会话信息 + 关联产物地址 + 聊天消息 + 旁路问答）：
// 产物只导出 id/title/path 地址，消息图片只导出 { id, name } 清单，不导出正文与原图；
// 空集合由 json(COALESCE(..., '[]')) 保证返回 []，且带 JSON 子类型以便嵌入上层 json_object
const EXPORT_SESSION_SQL = `
SELECT json_object(
  'session', json((
    SELECT json_object(
      'id', s.id,
      'subject', s.subject,
      'chapter', s.chapter,
      'status', s.status,
      'created_at', s.created_at,
      'updated_at', s.updated_at,
      'artifacts', json(COALESCE((
        SELECT json_group_array(
          json(json_object('id', a.id, 'title', a.title, 'path', a.path))
          ORDER BY sa.created_at ASC, sa.rowid ASC
        )
        FROM session_artifacts sa
        JOIN artifacts a ON a.id = sa.artifact_id AND a.owner_id = s.owner_id
        WHERE sa.session_id = s.id
      ), '[]'))
    )
    FROM learning_sessions s
    WHERE s.id = @sessionId
  )),
  'exported_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  'messages', json(COALESCE((
    SELECT json_group_array(
      json(json_object(
        'id', m.id,
        'role', m.role,
        'kind', m.kind,
        'content', m.content,
        'artifact_path', m.artifact_path,
        'created_at', m.created_at,
        'trace', CASE WHEN m.trace_json = '' THEN NULL ELSE json(m.trace_json) END,
        'trace_ms', m.trace_ms,
        'ttft_ms', m.ttft_ms,
        'output_tokens', m.output_tokens,
        'duration_ms', m.duration_ms,
        'images', json(COALESCE((
          SELECT json_group_array(
            json(json_object('id', img.value ->> 'id', 'name', img.value ->> 'name'))
            ORDER BY img.key ASC
          )
          FROM json_each(CASE WHEN m.images_json = '' THEN '[]' ELSE m.images_json END) img
        ), '[]'))
      ))
      ORDER BY m.created_at ASC, m.rowid ASC
    )
    FROM chat_messages m
    WHERE m.session_id = @sessionId
  ), '[]')),
  'btw_messages', json(COALESCE((
    SELECT json_group_array(
      json(json_object(
        'id', b.id,
        'question', b.question,
        'answer', b.answer,
        'status', b.status,
        'created_at', b.created_at
      ))
      ORDER BY b.created_at ASC, b.rowid ASC
    )
    FROM btw_messages b
    WHERE b.session_id = @sessionId
  ), '[]'))
) AS record
`

// 文件名非法字符（含换行）统一替换为下划线
function sanitizeFileNamePart(value: string): string {
  return value.replace(/[/\\:*?"<>|\r\n]/g, '_')
}

// 本地当天日期，格式 YYYYMMDD
function localDateStamp(now: Date): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}${month}${day}`
}

// 默认文件名：会话-<章节>-YYYYMMDD.json，章节为空时用「未命名」
function defaultExportFileName(chapter: string): string {
  const trimmed = chapter.trim()
  const name = trimmed ? sanitizeFileNamePart(trimmed) : '未命名'
  return `会话-${name}-${localDateStamp(new Date())}.json`
}

// 导出会话记录：主进程弹出系统「另存为」，把整份会话记录写成 JSON 文件
export async function exportSessionRecord(sessionId: string): Promise<SessionExportResult> {
  // 归属校验：不属于当前账户的会话直接拒绝
  if (!isSessionOwned(sessionId)) {
    return { success: false, message: '会话不存在' }
  }

  const row = getRawDb().prepare(EXPORT_SESSION_SQL).get({ sessionId }) as
    | { record: string }
    | undefined
  if (!row) {
    return { success: false, message: '会话不存在' }
  }
  const record = JSON.parse(row.record) as { session?: { chapter?: string } }
  const chapter = typeof record.session?.chapter === 'string' ? record.session.chapter : ''

  const picked = await dialog.showSaveDialog({
    // 默认落在系统「下载」目录，文件名 会话-<章节>-YYYYMMDD.json
    defaultPath: join(app.getPath('downloads'), defaultExportFileName(chapter)),
    filters: [{ name: 'JSON 文件', extensions: ['json'] }],
  })
  if (picked.canceled || !picked.filePath) {
    return { success: false }
  }

  await writeFile(picked.filePath, JSON.stringify(record, null, 2), 'utf-8')
  return { success: true, path: picked.filePath }
}
