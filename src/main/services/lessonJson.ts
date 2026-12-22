import { z } from 'zod'
import {
  LessonBlockSchema,
  NarrationSchema,
  type LessonBlock,
  type NarrationSegment,
} from '@shared/schemas/lesson.schema'

// 数据库存的卡片/逐字稿 JSON 解析：脏数据或解析失败统一返回空数组
export function parseBlocks(json: string): LessonBlock[] {
  try {
    return z.array(LessonBlockSchema).parse(JSON.parse(json))
  } catch {
    return []
  }
}

export function parseNarration(json: string): NarrationSegment[] {
  try {
    return NarrationSchema.parse(JSON.parse(json))
  } catch {
    return []
  }
}
