import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core'

// 本地登录账户（默认账号 root / 123456，首次启动自动创建）
export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  username: text('username').notNull(),
  passwordSalt: text('password_salt').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: integer('created_at').notNull(),
})

// 用户偏好设置（单用户，固定 id = 1）
export const appSettings = sqliteTable('app_settings', {
  id: integer('id').primaryKey(),
  baseUrl: text('base_url').notNull().default(''),
  encryptedApiKey: text('encrypted_api_key').notNull().default(''),
  modelName: text('model_name').notNull().default(''),
  speechRate: real('speech_rate').notNull().default(1.0),
  autoPlayAudio: integer('auto_play_audio').notNull().default(1),
  ttsVoice: text('tts_voice').notNull().default('zh-CN-XiaoxiaoNeural'),
  // 上次登录的账户 id（本地记住登录状态），空串表示未登录
  currentAccountId: text('current_account_id').notNull().default(''),
  // 设置页「工具」开关：启用的内置工具名 JSON 数组，空串表示全部启用
  enabledTools: text('enabled_tools').notNull().default(''),
  // 设置页「插件配置」：启用的插件 id JSON 数组，空串表示全部启用
  enabledPlugins: text('enabled_plugins').notNull().default(''),
  // 设置页「Agent」：AGENTS.md 内容（作为 Pi 上下文文件注入）、思考强度、上下文压缩与失败重试开关
  agentsMd: text('agents_md').notNull().default(''),
  thinkingLevel: text('thinking_level').notNull().default('medium'),
  retryEnabled: integer('retry_enabled').notNull().default(1),
  compactionEnabled: integer('compaction_enabled').notNull().default(1),
  // 压缩触发阈值（占模型上下文窗口的百分比，默认 80 表示用到 80% 时触发压缩）
  compactionThreshold: integer('compaction_threshold').notNull().default(80),
  // 当前选中的模型 id（新建会话默认使用，对话框切换模型时更新）
  currentModelId: text('current_model_id').notNull().default(''),
  // 当前选中的模型名（与 currentModelId 共同定位配置下的某个模型）
  currentModelName: text('current_model_name').notNull().default(''),
})

// 模型配置（设置页「大模型」：可配置多个模型，对话框里选择当前使用的模型）
export const models = sqliteTable('models', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  baseUrl: text('base_url').notNull().default(''),
  encryptedApiKey: text('encrypted_api_key').notNull().default(''),
  modelNames: text('model_names').notNull().default('[]'),
  contextWindow: integer('context_window').notNull().default(128000),
  createdAt: integer('created_at').notNull(),
})

// Pi 会话持久化：每个聊天会话一份 JSONL 全文（Pi SessionManager 只写文件，库里存正文，运行时再写回文件恢复）
export const piSessions = sqliteTable('pi_sessions', {
  sessionId: text('session_id').primaryKey(),
  content: text('content').notNull().default(''),
  updatedAt: integer('updated_at').notNull().default(0),
})

// 章节学习进度（会话）
export const learningSessions = sqliteTable('learning_sessions', {
  id: text('id').primaryKey(),
  // 所属账户 id（数据按账户隔离）
  ownerId: text('owner_id').notNull().default(''),
  subject: text('subject').notNull().default(''),
  chapter: text('chapter').notNull(),
  status: text('status').notNull().default('IN_PROGRESS'),
  artifactId: text('artifact_id').notNull().default(''),
  // 默认产物对应的库内虚拟路径（与 artifact_id 同步），打开文件按路径访问内容
  artifactPath: text('artifact_path').notNull().default(''),
  // 会话只保存绑定的产物 id（session_artifacts + artifact_id），卡片与念白不复制到会话，按 id 查询产物表
  // 本会话在对话框里选中的模型 id，空串表示用全局当前模型
  modelId: text('model_id').notNull().default(''),
  // 本会话选中的模型名，空串表示用全局当前模型
  modelName: text('model_name').notNull().default(''),
  // 答题进度（服务端运行时状态，JSON），刷新/重启后恢复
  quizStateJson: text('quiz_state_json').notNull().default(''),
  // 答题页 UI 进度（题号/队列/是否完成，JSON）
  quizUiJson: text('quiz_ui_json').notNull().default(''),
  // 当前停住的检查点卡片 id，刷新后据此恢复检查点
  checkpointBlockId: text('checkpoint_block_id').notNull().default(''),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

// 产物（Agent 生成的文档，独立于会话保存）：内容存 SQLite，按库内虚拟路径寻址
export const artifacts = sqliteTable('artifacts', {
  id: text('id').primaryKey(),
  // 所属账户 id（产物按账户隔离）
  ownerId: text('owner_id').notNull().default(''),
  // 生成该产物的会话 id，空串表示源对话已被删除
  sessionId: text('session_id').notNull().default(''),
  title: text('title').notNull().default(''),
  // 产物类型：lesson 讲义（卡片+讲稿） / document 文档（md、html 等）
  kind: text('kind').notNull().default('lesson'),
  // 文档格式：lesson / md / html 等，资料库按它选择预览方式
  format: text('format').notNull().default('lesson'),
  // 库内虚拟路径：artifacts/<产物id>/<文件名>
  path: text('path').notNull().default(''),
  // 文档正文（md、html 原文）；讲义内容在 blocks_json / narration_json
  content: text('content').notNull().default(''),
  blocksJson: text('blocks_json').notNull().default('[]'),
  narrationJson: text('narration_json').notNull().default('[]'),
  audioReady: integer('audio_ready').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

// 会话与产物关联（一个会话可关联多个产物，也可把已有产物添加到会话）
export const sessionArtifacts = sqliteTable('session_artifacts', {
  sessionId: text('session_id').notNull(),
  artifactId: text('artifact_id').notNull(),
  createdAt: integer('created_at').notNull(),
})

// 会话聊天消息
export const chatMessages = sqliteTable('chat_messages', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  role: text('role').notNull(),
  kind: text('kind').notNull().default('text'),
  content: text('content').notNull().default(''),
  artifactId: text('artifact_id'),
  // 产物卡片消息对应的产物虚拟路径，点击卡片按路径打开
  artifactPath: text('artifact_path').notNull().default(''),
  // AI 回复的思考过程（步骤 / 技能调用 / 思考内容，JSON 数组），空串表示没有记录
  traceJson: text('trace_json').notNull().default(''),
  // 思考过程耗时（毫秒）
  traceMs: integer('trace_ms').notNull().default(0),
  createdAt: integer('created_at').notNull(),
})

// 技能配置（技能文件内容存 files：相对路径 -> 文本内容；dir_path 仅为兼容旧库保留，不再使用）
export const skillConfigs = sqliteTable('skill_configs', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  dirPath: text('dir_path').notNull().default(''),
  enabled: integer('enabled').notNull().default(1),
  files: text('files').notNull().default('{}'),
  createdAt: integer('created_at').notNull(),
})

// MCP 服务器配置（传输方式、命令/URL、环境变量、请求头整体加密存 config_json）
export const mcpServers = sqliteTable('mcp_servers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  encryptedConfig: text('encrypted_config').notNull().default(''),
  enabled: integer('enabled').notNull().default(1),
  createdAt: integer('created_at').notNull(),
})

// 本地错题本
export const mistakeRecords = sqliteTable('mistake_records', {
  id: text('id').primaryKey(),
  // 所属账户 id（错题本按账户隔离）
  ownerId: text('owner_id').notNull().default(''),
  sessionId: text('session_id').notNull(),
  chapter: text('chapter').notNull(),
  questionJson: text('question_json').notNull(),
  wrongKey: text('wrong_key').notNull(),
  retryCount: integer('retry_count').notNull().default(0),
  isResolved: integer('is_resolved').notNull().default(0),
  createdAt: integer('created_at').notNull(),
})
