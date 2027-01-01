import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { app } from 'electron'
import { join } from 'path'
import * as schema from './schema'

export type AppDb = BetterSQLite3Database<typeof schema>

let sqlite: Database.Database | null = null
let appDb: AppDb | null = null

// 建表语句与 drizzle schema 保持一致；使用 IF NOT EXISTS 保证重复启动幂等
const CREATE_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY,
  speech_rate REAL NOT NULL DEFAULT 1.0,
  auto_play_audio INTEGER NOT NULL DEFAULT 1,
  tts_voice TEXT NOT NULL DEFAULT 'zh-CN-XiaoxiaoNeural',
  current_account_id TEXT NOT NULL DEFAULT '',
  enabled_tools TEXT NOT NULL DEFAULT '',
  enabled_plugins TEXT NOT NULL DEFAULT '',
  agents_md TEXT NOT NULL DEFAULT '',
  thinking_level TEXT NOT NULL DEFAULT 'medium',
  retry_enabled INTEGER NOT NULL DEFAULT 1,
  retry_max_retries INTEGER NOT NULL DEFAULT 2,
  compaction_enabled INTEGER NOT NULL DEFAULT 1,
  compaction_threshold INTEGER NOT NULL DEFAULT 80,
  current_model_id TEXT NOT NULL DEFAULT '',
  current_model_name TEXT NOT NULL DEFAULT '',
  session_model_isolated INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS model_providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  api_format TEXT NOT NULL DEFAULT 'openai-completions',
  base_url TEXT NOT NULL DEFAULT '',
  encrypted_api_key TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS model_entries (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL DEFAULT '',
  model_id TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  context_window INTEGER NOT NULL DEFAULT 1000000,
  max_output_tokens INTEGER NOT NULL DEFAULT 100000,
  supports_reasoning INTEGER NOT NULL DEFAULT 1,
  supports_vision INTEGER NOT NULL DEFAULT 1,
  thinking_levels TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pi_sessions (
  session_id TEXT PRIMARY KEY,
  content TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS learning_sessions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  chapter TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  artifact_id TEXT NOT NULL DEFAULT '',
  workspace_id TEXT NOT NULL DEFAULT '',
  artifact_path TEXT NOT NULL DEFAULT '',
  quiz_state_json TEXT NOT NULL DEFAULT '',
  quiz_ui_json TEXT NOT NULL DEFAULT '',
  checkpoint_block_id TEXT NOT NULL DEFAULT '',
  parent_session_id TEXT NOT NULL DEFAULT '',
  branch_from_message_id TEXT NOT NULL DEFAULT '',
  pinned_at INTEGER NOT NULL DEFAULT 0,
  unread_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
,
  model_id TEXT NOT NULL DEFAULT '',
  model_name TEXT NOT NULL DEFAULT '',
  thinking_level TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT '',
  session_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'lesson',
  format TEXT NOT NULL DEFAULT 'lesson',
  path TEXT NOT NULL DEFAULT '',
  folder_id TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  blocks_json TEXT NOT NULL DEFAULT '[]',
  narration_json TEXT NOT NULL DEFAULT '[]',
  audio_ready INTEGER NOT NULL DEFAULT 0,
  pinned_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS artifact_folders (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  parent_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS session_artifacts (
  session_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (session_id, artifact_id)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  content TEXT NOT NULL DEFAULT '',
  artifact_id TEXT,
  artifact_path TEXT NOT NULL DEFAULT '',
  trace_json TEXT NOT NULL DEFAULT '',
  timeline_json TEXT NOT NULL DEFAULT '',
  trace_ms INTEGER NOT NULL DEFAULT 0,
  ttft_ms INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  model_name TEXT NOT NULL DEFAULT '',
  thinking_level TEXT NOT NULL DEFAULT '',
  images_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_images (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  data_url TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS skill_configs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  dir_path TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  builtin INTEGER NOT NULL DEFAULT 0,
  files TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mcp_servers (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  encrypted_config TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS btw_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_configs (
  owner_id TEXT PRIMARY KEY,
  agents_md TEXT NOT NULL DEFAULT ''
);
`

// 旧版本数据库补列（幂等）
function ensureColumn(
  conn: Database.Database,
  table: string,
  column: string,
  definition: string
): void {
  const columns = conn.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  if (!columns.some((c) => c.name === column)) {
    conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

export function initDatabase(): AppDb {
  const dbFile = join(app.getPath('userData'), 'ai-tutor.db')
  sqlite = new Database(dbFile)
  sqlite.pragma('journal_mode = WAL')
  sqlite.exec(CREATE_TABLES_SQL)
  ensureColumn(sqlite, 'learning_sessions', 'artifact_id', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：会话独立绑定的工作空间 id
  ensureColumn(sqlite, 'learning_sessions', 'workspace_id', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：账户归属与答题/检查点进度
  ensureColumn(sqlite, 'learning_sessions', 'owner_id', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'learning_sessions', 'quiz_state_json', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'learning_sessions', 'quiz_ui_json', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'learning_sessions', 'checkpoint_block_id', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：工作空间最近一次被选为当前会话工作空间的时间（毫秒时间戳）
  ensureColumn(sqlite, 'workspaces', 'last_used_at', 'INTEGER NOT NULL DEFAULT 0')
  // 存量工作空间没有使用记录，回填为创建时间，保证按最近使用排序时顺序稳定
  sqlite.exec('UPDATE workspaces SET last_used_at = created_at WHERE last_used_at = 0')
  ensureColumn(sqlite, 'artifacts', 'owner_id', "TEXT NOT NULL DEFAULT ''")
  // 产物路径寻址：类型、格式、虚拟路径、文档正文；会话与产物卡片消息同步保存路径
  ensureColumn(sqlite, 'artifacts', 'kind', "TEXT NOT NULL DEFAULT 'lesson'")
  ensureColumn(sqlite, 'artifacts', 'format', "TEXT NOT NULL DEFAULT 'lesson'")
  ensureColumn(sqlite, 'artifacts', 'path', "TEXT NOT NULL DEFAULT ''")
  // 资料库自定义归类：产物所属文件夹 id，空串表示未归类
  ensureColumn(sqlite, 'artifacts', 'folder_id', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：资料库文件夹支持嵌套，parent_id 为空表示顶层
  ensureColumn(sqlite, 'artifact_folders', 'parent_id', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'artifacts', 'content', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'learning_sessions', 'artifact_path', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：分支会话的父会话 id 与分叉点消息 id（空串表示非分支）
  ensureColumn(sqlite, 'learning_sessions', 'parent_session_id', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'learning_sessions', 'branch_from_message_id', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：会话与产物的置顶时间戳（0 表示未置顶）
  ensureColumn(sqlite, 'learning_sessions', 'pinned_at', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(sqlite, 'artifacts', 'pinned_at', 'INTEGER NOT NULL DEFAULT 0')
  // 旧库补列：会话未读时间戳（0 表示已读）
  ensureColumn(sqlite, 'learning_sessions', 'unread_at', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(sqlite, 'chat_messages', 'artifact_path', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'app_settings', 'current_account_id', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：设置页「提示词」配置的全局系统提示词
  // system_prompt 列已废弃（自定义系统提示词改为 AGENTS.md），旧库保留列不再使用
  // 旧库补列：设置页「工具」开关（启用工具名 JSON 数组，空串表示全部启用）
  ensureColumn(sqlite, 'app_settings', 'enabled_tools', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：设置页「插件配置」开关（启用插件 id JSON 数组，空串表示全部启用）
  ensureColumn(sqlite, 'app_settings', 'enabled_plugins', "TEXT NOT NULL DEFAULT ''")
  // 旧产物补列：逐字稿清单与音频完成标记
  ensureColumn(sqlite, 'artifacts', 'narration_json', "TEXT NOT NULL DEFAULT '[]'")
  ensureColumn(sqlite, 'artifacts', 'audio_ready', 'INTEGER NOT NULL DEFAULT 0')
  // 旧库补列：AI 回复的思考过程（步骤 / 技能调用 / 思考内容）与耗时
  ensureColumn(sqlite, 'chat_messages', 'trace_json', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：助手回复时间线（正文与思考/工具日志按发生顺序交错）
  ensureColumn(sqlite, 'chat_messages', 'timeline_json', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'chat_messages', 'trace_ms', 'INTEGER NOT NULL DEFAULT 0')
  // 旧库补列：助手回复的首字延迟、输出 token 数与生成耗时
  ensureColumn(sqlite, 'chat_messages', 'ttft_ms', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(sqlite, 'chat_messages', 'output_tokens', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(sqlite, 'chat_messages', 'duration_ms', 'INTEGER NOT NULL DEFAULT 0')
  // 旧库补列：助手回复使用的思考等级
  ensureColumn(sqlite, 'chat_messages', 'thinking_level', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：助手回复所用的模型显示名称
  ensureColumn(sqlite, 'chat_messages', 'model_name', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：用户消息附带的图片清单（原图存 chat_images 表）
  ensureColumn(sqlite, 'chat_messages', 'images_json', "TEXT NOT NULL DEFAULT '[]'")
  // 旧库补列：技能文件内容（相对路径 -> 文本内容的 JSON），数据源从磁盘目录改为数据库
  ensureColumn(sqlite, 'skill_configs', 'files', "TEXT NOT NULL DEFAULT '{}'")
  // 旧库补列：技能归属账户（按账户隔离）
  ensureColumn(sqlite, 'skill_configs', 'owner_id', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：系统内置技能标记（1=内置）
  ensureColumn(sqlite, 'skill_configs', 'builtin', 'INTEGER NOT NULL DEFAULT 0')
  // 旧库补列：MCP 配置归属账户（按账户隔离）
  ensureColumn(sqlite, 'mcp_servers', 'owner_id', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：设置页「Agent」的 AGENTS.md、思考强度、压缩与重试开关
  ensureColumn(sqlite, 'app_settings', 'agents_md', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'app_settings', 'thinking_level', "TEXT NOT NULL DEFAULT 'medium'")
  ensureColumn(sqlite, 'app_settings', 'retry_enabled', 'INTEGER NOT NULL DEFAULT 1')
  // 旧库补列：失败重试最大次数（1~5）
  ensureColumn(sqlite, 'app_settings', 'retry_max_retries', 'INTEGER NOT NULL DEFAULT 2')
  ensureColumn(sqlite, 'app_settings', 'compaction_enabled', 'INTEGER NOT NULL DEFAULT 1')
  ensureColumn(sqlite, 'app_settings', 'compaction_threshold', 'INTEGER NOT NULL DEFAULT 80')
  ensureColumn(sqlite, 'app_settings', 'current_model_id', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：会话选中的模型 id 与模型名
  ensureColumn(sqlite, 'learning_sessions', 'model_id', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(sqlite, 'learning_sessions', 'model_name', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：会话最近一次回复运行状态
  ensureColumn(sqlite, 'learning_sessions', 'reply_state', "TEXT NOT NULL DEFAULT 'idle'")
  // 旧库存在已废弃的 models 表时补齐多模型名字段，供 ensureDefaultModels 迁移；新库已无该表，直接跳过
  const hasLegacyModelsTable =
    sqlite
      .prepare("select name from sqlite_master where type = 'table' and name = 'models'")
      .all().length > 0
  if (hasLegacyModelsTable) {
    const modelColumns = sqlite.prepare('PRAGMA table_info(models)').all() as { name: string }[]
    if (!modelColumns.some((c) => c.name === 'model_names')) {
      ensureColumn(sqlite, 'models', 'model_names', "TEXT NOT NULL DEFAULT '[]'")
      if (modelColumns.some((c) => c.name === 'model_name')) {
        sqlite.exec(`UPDATE models SET model_names = '["' || replace(model_name, '"', '\\"') || '"]' WHERE (model_names = '' OR model_names = '[]') AND model_name <> ''`)
      }
    }
  }
  // 旧库补列：当前选中的模型名（与 current_model_id 一起表达选中项）
  ensureColumn(sqlite, 'app_settings', 'current_model_name', "TEXT NOT NULL DEFAULT ''")
  // 旧库补列：会话独立模型选择开关（0=全部会话共用全局选择）
  ensureColumn(sqlite, 'app_settings', 'session_model_isolated', 'INTEGER NOT NULL DEFAULT 0')
  // 旧库补列：会话选中的思考等级（空串表示未设置、回落全局）
  ensureColumn(sqlite, 'learning_sessions', 'thinking_level', "TEXT NOT NULL DEFAULT ''")
  // 回填历史会话-产物关联（幂等）：产物创建会话 + 会话默认产物
  sqlite.exec(`
INSERT OR IGNORE INTO session_artifacts (session_id, artifact_id, created_at)
  SELECT session_id, id, created_at FROM artifacts WHERE session_id <> '';
INSERT OR IGNORE INTO session_artifacts (session_id, artifact_id, created_at)
  SELECT id, artifact_id, created_at FROM learning_sessions WHERE artifact_id <> '';
`)
  // 旧数据迁移（幂等）：AGENTS.md 改为按账户隔离，首次建表时把旧的全局内容归给最早账户
  sqlite.exec(`
INSERT OR IGNORE INTO agent_configs (owner_id, agents_md)
  SELECT a.id, s.agents_md FROM app_settings s
  JOIN (SELECT id FROM accounts ORDER BY created_at ASC LIMIT 1) a
  WHERE s.id = 1 AND s.agents_md <> '' AND NOT EXISTS (SELECT 1 FROM agent_configs);
`)
  appDb = drizzle(sqlite, { schema })
  return appDb
}

export function getDb(): AppDb {
  if (!appDb) {
    throw new Error('数据库尚未初始化')
  }
  return appDb
}

// 原生 SQLite 连接：需要执行原生 SQL（含命名参数绑定）时使用
export function getRawDb(): Database.Database {
  if (!sqlite) {
    throw new Error('数据库尚未初始化')
  }
  return sqlite
}

export function closeDatabase(): void {
  sqlite?.close()
  sqlite = null
  appDb = null
}
