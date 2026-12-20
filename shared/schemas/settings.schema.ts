import { z } from 'zod'

// 本地系统音色标识：走 Windows 自带朗读引擎，离线合成、不限流
export const LOCAL_TTS_VOICE = 'huihui-local'

// 可选中文音色（前四项为 node-edge-tts 在线音色，最后一项为 Windows 本地音色）
export const TTS_VOICES = [
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓（女声，温柔）' },
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊（女声，活泼）' },
  { id: 'zh-CN-YunxiNeural', label: '云希（男声，阳光）' },
  { id: 'zh-CN-YunyangNeural', label: '云扬（男声，专业）' },
  { id: LOCAL_TTS_VOICE, label: '惠惠（本地语音，离线不限流）' },
] as const

export const DEFAULT_TTS_VOICE = TTS_VOICES[0].id

// 设置弹窗读取的配置（apiKey 不回传明文，只回传掩码与是否存在）
export const AppSettingsDTOSchema = z.object({
  baseUrl: z.string(),
  modelName: z.string(),
  speechRate: z.number().min(0.8).max(1.5),
  autoPlayAudio: z.boolean(),
  ttsVoice: z.string(),
  hasApiKey: z.boolean(),
  apiKeyMasked: z.string(),
})

export type AppSettingsDTO = z.infer<typeof AppSettingsDTOSchema>

// 保存设置：apiKey 留空表示保持原有密钥不变
export const SaveSettingsInputSchema = z.object({
  baseUrl: z.string().trim().min(1),
  apiKey: z.string().optional(),
  modelName: z.string().trim().min(1),
  speechRate: z.number().min(0.8).max(1.5),
  autoPlayAudio: z.boolean(),
  ttsVoice: z.string().trim().min(1),
})

export type SaveSettingsInput = z.infer<typeof SaveSettingsInputSchema>

// 测试连通性：apiKey 缺省时使用已保存的密钥
export const TestConnectionInputSchema = z.object({
  baseUrl: z.string().trim().min(1),
  apiKey: z.string().optional(),
  modelName: z.string().trim().min(1),
})

export type TestConnectionInput = z.infer<typeof TestConnectionInputSchema>

// 测试朗读：使用当前表单的音色/语速合成一段固定试听文本
export const TestTtsInputSchema = z.object({
  voice: z.string().trim().min(1),
  rate: z.number().min(0.8).max(1.5),
})

export type TestTtsInput = z.infer<typeof TestTtsInputSchema>
