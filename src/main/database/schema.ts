import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core'

// 本地登录账户（默认账号 niko / 123456，首次启动自动创建）
export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  username: text('username').notNull(),
  passwordSalt: text('password_salt').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: integer('created_at').notNull(),
})

// 用户偏好设置（单用户，固定 id = 1）
// 注意：旧版单条大模型配置列（base_url / encrypted_api_key / model_name / context_window）已废弃并迁移到 models 表，
// 不再出现在 schema 中（旧库里的残留列由 ensureDefaultModels 用原生 SQL 兜底读取，新库不存在这些列）
export const appSettings = sqliteTable('app_settings', {
  id: integer('id').primaryKey(),
  speechRate: real('speech_rate').notNull().default(1.0),
  autoPlayAudio: integer('auto_play_audio').notNull().default(1),
  ttsVoice: text('tts_voice').notNull().default('zh-CN-XiaoxiaoNeural'),
  // 上次登录的账户 id（本地记住登录状态），空串表示未登录
  currentAccountId: text('current_account_id').notNull().default(''),
  // 设置页「工具」开关：启用的内置工具名 JSON 数组，空串表示全部启用
  enabledTools: text('enabled_tools').notNull().default(''),
  // 设置页「插件配置」：启用的插件 id JSON 数组，空串表示全部启用
  enabledPlugins: text('enabled_plugins').notNull().default(''),
  // 设置页：AGENTS.md（Agent 面板）、思考强度、上下文压缩与失败重试（大模型 -> 上下文与重试）
  agentsMd: text('agents_md').notNull().default(''),
  thinkingLevel: text('thinking_level').notNull().default('medium'),
  retryEnabled: integer('retry_enabled').notNull().default(1),
  // 失败重试最大次数（1~5，默认 2）
  retryMaxRetries: integer('retry_max_retries').notNull().default(2),
  compactionEnabled: integer('compaction_enabled').notNull().default(1),
  // 压缩触发阈值（占模型上下文窗口的百分比，默认 80 表示用到 80% 时触发压缩）
  compactionThreshold: integer('compaction_threshold').notNull().default(80),
  // 当前选中的模型 id（新建会话默认使用，对话框切换模型时更新）
  currentModelId: text('current_model_id').notNull().default(''),
  // 当前选中的模型名（与 currentModelId 共同定位配置下的某个模型）
  currentModelName: text('current_model_name').notNull().default(''),
  // 设置页「大模型」开关：1=每个会话各自保存模型与思考等级，0=全部会话共用全局选择
  sessionModelIsolated: integer('session_model_isolated').notNull().default(0),
})

// 模型接口配置（设置页「大模型」：接口格式 / Base URL / API Key），一个接口下可挂多个模型
export const modelProviders = sqliteTable('model_providers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  // 接口格式：openai-completions / openai-responses / anthropic-messages / google-generative-ai
  apiFormat: text('api_format').notNull().default('openai-completions'),
  baseUrl: text('base_url').notNull().default(''),
  encryptedApiKey: text('encrypted_api_key').notNull().default(''),
  createdAt: integer('created_at').notNull(),
})

// 模型配置（接口下每个模型独立配置窗口、输出上限、思考/图片能力与思考档位）
export const modelEntries = sqliteTable('model_entries', {
  id: text('id').primaryKey(),
  providerId: text('provider_id').notNull().default(''),
  modelId: text('model_id').notNull().default(''),
  displayName: text('display_name').notNull().default(''),
  contextWindow: integer('context_window').notNull().default(1000000),
  maxOutputTokens: integer('max_output_tokens').notNull().default(100000),
  supportsReasoning: integer('supports_reasoning').notNull().default(1),
  supportsVision: integer('supports_vision').notNull().default(1),
  // 该模型可用的思考档位（JSON 数组，关闭档固定可用）
  thinkingLevels: text('thinking_levels').notNull().default('[]'),
  createdAt: integer('created_at').notNull(),
})

// Pi 会话持久化：每个聊天会话一份 JSONL 全文（Pi SessionManager 只写文件，库里存正文，运行时再写回文件恢复）
export const piSessions = sqliteTable('pi_sessions', {
  sessionId: text('session_id').primaryKey(),
  content: text('content').notNull().default(''),
  updatedAt: integer('updated_at').notNull().default(0),
})

// 工作空间（本地项目目录）：会话按 workspace_id 独立绑定，空串表示
export const workspaces = sqliteTable('workspaces', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().default(''),
  name: text('name').notNull(),
  // 本地绝对路径（应用数据目录下 pi-agent/workspaces/<目录名>）
  path: text('path').notNull(),
  createdAt: integer('created_at').notNull(),
  // 最近一次被选为当前会话工作空间的时间（毫秒时间戳），用于按最近使用排序
  lastUsedAt: integer('last_used_at').notNull().default(0),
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
  // 绑定的工作空间 id，空串表示不在项目中工作
  workspaceId: text('workspace_id').notNull().default(''),
  // 默认产物对应的库内虚拟路径（与 artifact_id 同步），打开文件按路径访问内容
  artifactPath: text('artifact_path').notNull().default(''),
  // 会话只保存绑定的产物 id（session_artifacts + artifact_id），卡片与念白不复制到会话，按 id 查询产物表
  // 本会话在对话框里选中的模型 id，空串表示用全局当前模型
  modelId: text('model_id').notNull().default(''),
  // 本会话选中的模型名，空串表示用全局当前模型
  modelName: text('model_name').notNull().default(''),
  // 本会话选中的思考等级，空串表示未设置、回落全局思考等级
  thinkingLevel: text('thinking_level').notNull().default(''),
  // 父会话 id（分支会话指向来源会话），空串表示顶层普通会话；不限层级，只记直接父
  parentSessionId: text('parent_session_id').notNull().default(''),
  // 分叉点消息 id（父会话中的那条消息），空串表示非分支会话
  branchFromMessageId: text('branch_from_message_id').notNull().default(''),
  // 置顶时间戳（毫秒），0 表示未置顶；置顶会话在列表与工作空间分组里排最前
  pinnedAt: integer('pinned_at').notNull().default(0),
  // 未读时间戳（毫秒），0 表示已读：回复处理结束后写入，用户打开会话后清零
  unreadAt: integer('unread_at').notNull().default(0),
  // 最近一次 AI 回复运行状态：idle / ing / success / error（左侧列表未悬停时展示）
  replyState: text('reply_state').notNull().default('idle'),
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
// 资料库自定义文件夹：按账户隔离，删除文件夹只解绑产物不删产物
export const artifactFolders = sqliteTable('artifact_folders', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().default(''),
  name: text('name').notNull().default(''),
  // 父文件夹 id，空串表示顶层文件夹；最多嵌套 5 层
  parentId: text('parent_id').notNull().default(''),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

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
  // 所属自定义文件夹 id，空串表示未归类；一份产物同时只归一个文件夹
  folderId: text('folder_id').notNull().default(''),
  // 文档正文（md、html 原文）；讲义内容在 blocks_json / narration_json
  content: text('content').notNull().default(''),
  blocksJson: text('blocks_json').notNull().default('[]'),
  narrationJson: text('narration_json').notNull().default('[]'),
  audioReady: integer('audio_ready').notNull().default(0),
  // 置顶时间戳（毫秒），0 表示未置顶；置顶产物在列表与文件夹分组里排最前
  pinnedAt: integer('pinned_at').notNull().default(0),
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
  // 助手回复时间线（正文文本段与思考/工具项按发生顺序交错，JSON 数组），空串表示旧消息无时间线
  timelineJson: text('timeline_json').notNull().default(''),
  // 思考过程耗时（毫秒）
  traceMs: integer('trace_ms').notNull().default(0),
  // 助手回复首字延迟（毫秒），0 表示未记录
  ttftMs: integer('ttft_ms').notNull().default(0),
  // 助手回复输出 token 数与生成耗时（毫秒），0 表示未记录
  outputTokens: integer('output_tokens').notNull().default(0),
  durationMs: integer('duration_ms').notNull().default(0),
  // 助手回复所使用的模型显示名称（如 Hy4.1 flash），空串表示未记录
  modelName: text('model_name').notNull().default(''),
  // 助手回复所使用的思考等级（off/minimal/low/medium/high/xhigh/max），空串表示未记录
  thinkingLevel: text('thinking_level').notNull().default(''),
  // 用户消息附带的图片清单（[{ id, name }]，原图存 chat_images 表）
  imagesJson: text('images_json').notNull().default('[]'),
  createdAt: integer('created_at').notNull(),
})

// 对话图片原图（data URL，按消息 id 归属，供已发送图片点击查看大图）
export const chatImages = sqliteTable('chat_images', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  messageId: text('message_id').notNull(),
  name: text('name').notNull().default(''),
  dataUrl: text('data_url').notNull(),
  createdAt: integer('created_at').notNull(),
})

// 技能配置（技能文件内容存 files：相对路径 -> 文本内容；dir_path 仅为兼容旧库保留，不再使用）
export const skillConfigs = sqliteTable('skill_configs', {
  id: text('id').primaryKey(),
  // 所属账户 id（技能按账户隔离）
  ownerId: text('owner_id').notNull().default(''),
  name: text('name').notNull(),
  dirPath: text('dir_path').notNull().default(''),
  enabled: integer('enabled').notNull().default(1),
  // 1=系统内置技能（不可删除、不可编辑，可开关）
  builtin: integer('builtin').notNull().default(0),
  files: text('files').notNull().default('{}'),
  createdAt: integer('created_at').notNull(),
})

// 旁路问答消息（/btw）：与主会话绑定、独立于主对话历史
export const btwMessages = sqliteTable('btw_messages', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  question: text('question').notNull(),
  answer: text('answer').notNull().default(''),
  status: text('status').notNull().default('pending'),
  createdAt: integer('created_at').notNull(),
})

// MCP 服务器配置（传输方式、命令/URL、环境变量、请求头整体加密存 config_json）
export const mcpServers = sqliteTable('mcp_servers', {
  id: text('id').primaryKey(),
  // 所属账户 id（MCP 配置按账户隔离）
  ownerId: text('owner_id').notNull().default(''),
  name: text('name').notNull(),
  encryptedConfig: text('encrypted_config').notNull().default(''),
  enabled: integer('enabled').notNull().default(1),
  createdAt: integer('created_at').notNull(),
})

// 每个账户的 AGENTS.md 上下文文件内容（按账户隔离）
export const agentConfigs = sqliteTable('agent_configs', {
  ownerId: text('owner_id').primaryKey(),
  agentsMd: text('agents_md').notNull().default(''),
})
