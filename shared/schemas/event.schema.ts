import { z } from 'zod'
import { InteractiveQuizBlockSchema, VoiceScriptSchema } from './lesson.schema'

// 随用户消息一起发给模型的内联图片（base64，不保存文件、不落库）
// data 上限按前端压缩后的 JPEG 留余量，防止超大 base64 撑爆 WS 帧和主进程内存
export const ChatImageSchema = z.object({
  mimeType: z.string().min(1).max(64),
  data: z.string().min(1).max(8_000_000),
})
export type ChatImage = z.infer<typeof ChatImageSchema>

export const UserEventSchema = z.object({
  session_id: z.string(),
  chapter: z.string(),
  active_block_id: z.string().nullable(),
  // 前端即时展示的用户发言文案，服务端写入会话记录以支持刷新后恢复
  user_text: z.string().optional(),
  event_type: z.enum([
    'OPTION_CLICK', // 点击小测选项
    'VARIANT_REQUEST', // 学生主动请求生成同类变式题（答错后不默认生成）
    'HINT_CLICK', // 点击求助提示
    'BLOCK_REPLAY', // 点击卡片重听
    'CHECKPOINT_RETRY', // 检查点没听懂，换个说法重讲
    'FEYNMAN_EXPLAIN', // 费曼挑战：学生用自己的话讲解知识点
    'QUIZ_EXPLAIN', // 学生主动要求讲解某道做过的题
    'TEXT_SELECTION_ASK', // 划词点击“没看懂这步”
    'CHIP_QUESTION_CLICK', // 点击“猜你想问”胶囊
    'SIMPLIFY_REPLY', // 点击 AI 回复下的“没听懂，换个更通俗的方式讲讲”
    'PACE_ADJUST', // 点击“太快了 / 太简单”
    'USER_INPUT', // 语音转文字或底部输入框提问
  ]),
  payload: z.object({
    selected_key: z.enum(['A', 'B', 'C', 'D']).optional(),
    selected_text: z.string().optional(), // 划词追问时的选中片段
    chip_question: z.string().optional(), // 点击的预设问题文本
    pace_direction: z.enum(['SLOWER', 'FASTER']).optional(),
    user_message: z.string().optional(), // 自由输入文本
    images: z.array(ChatImageSchema).max(5).optional(), // 随消息发送给模型的内联图片（base64），最多 5 张
    target_reply: z.string().optional(), // 需要换通俗方式重讲的 AI 回复原文
  }),
})

export type UserEvent = z.infer<typeof UserEventSchema>

// 主进程对各类交互事件的统一返回（语音由主进程另行推送 lesson:audio-ready）
export const InteractionResultSchema = z.object({
  kind: z.enum([
    'FEEDBACK_CORRECT', // 答对鼓励
    'FEEDBACK_WRONG', // 答错纠偏（附解析与变式题）
    'HINT', // 启发式提示（不泄底）
    'EXPLANATION', // 划词/胶囊/自由提问的专项解答
    'PACE_ACK', // 节奏调节确认
    'REPLAY', // 重听（文本由前端本地卡片给出）
  ]),
  text: z.string(),
  // 交互回复的讲稿同样支持按页面区块分段，兼容旧版整段字符串
  voice_script: VoiceScriptSchema,
  variant_quiz: InteractiveQuizBlockSchema.nullable().optional(),
  resolved: z.boolean().optional(), // 错题是否已通过变式题巩固
  variant_limit: z.boolean().optional(), // 是否已达变式题轮次上限，不再生成新变式题
  practice_block_ids: z.array(z.string()).optional(), // 学生要题时新增到本课产物里的练习题卡片 ID
  new_artifact: z
    .object({ sessionId: z.string(), artifactId: z.string(), chapter: z.string() })
    .optional(), // 同一对话中新建了产物（前端切换到新产物并进入生成态）
})

export type InteractionResult = z.infer<typeof InteractionResultSchema>
