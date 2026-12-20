import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core'

// 用户偏好设置（单用户，固定 id = 1）
export const appSettings = sqliteTable('app_settings', {
  id: integer('id').primaryKey(),
  baseUrl: text('base_url').notNull().default(''),
  encryptedApiKey: text('encrypted_api_key').notNull().default(''),
  modelName: text('model_name').notNull().default(''),
  speechRate: real('speech_rate').notNull().default(1.0),
  autoPlayAudio: integer('auto_play_audio').notNull().default(1),
  ttsVoice: text('tts_voice').notNull().default('zh-CN-XiaoxiaoNeural'),
})

// 章节学习进度
export const learningSessions = sqliteTable('learning_sessions', {
  id: text('id').primaryKey(),
  subject: text('subject').notNull().default(''),
  chapter: text('chapter').notNull(),
  status: text('status').notNull().default('IN_PROGRESS'),
  blocksJson: text('blocks_json').notNull().default('[]'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

// 本地错题本
export const mistakeRecords = sqliteTable('mistake_records', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  chapter: text('chapter').notNull(),
  questionJson: text('question_json').notNull(),
  wrongKey: text('wrong_key').notNull(),
  retryCount: integer('retry_count').notNull().default(0),
  isResolved: integer('is_resolved').notNull().default(0),
  createdAt: integer('created_at').notNull(),
})
