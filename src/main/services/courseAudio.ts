import { and, eq } from 'drizzle-orm'
import type { AudioReadyPayload } from '@shared/schemas/ipc'
import { getDb } from '../database'
import { artifacts } from '../database/schema'
import { requireAccountId } from './auth'
import { readPrebuiltAudio } from './audioPrebuild'
import { parseBlocks, parseNarration } from './lessonJson'
import { isNarrationSection } from './speechScript'

// 读取产物已预生成的整份课程讲解音频（按讲稿顺序），用于刷新/重进课程后恢复整课播放。
// 段序、检查点判定与 runLessonGeneration 实时推送保持同一套规则，保证断点提问与高亮一致。
export function getArtifactCourseAudio(artifactId: string): AudioReadyPayload[] {
  const ownerId = requireAccountId()
  const row = getDb()
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, artifactId), eq(artifacts.ownerId, ownerId)))
    .get()
  if (!row) return []

  const blocks = parseBlocks(row.blocksJson)
  const narration = parseNarration(row.narrationJson)
  const blockTypeById = new Map(blocks.map((block) => [block.block_id, block.type]))
  const isCheckpointIndex = (index: number): boolean => {
    const segment = narration[index]
    if (!segment) return false
    const type = blockTypeById.get(segment.block_id ?? '')
    if (type !== 'KNOWLEDGE_POINT' && type !== 'EXAMPLE_PROBLEM' && type !== 'PITFALL_ANALYSIS') {
      return false
    }
    if (isNarrationSection(segment.section)) return false
    const next = narration[index + 1]
    if (!next) return true
    if (next.block_id !== segment.block_id) return true
    return next.section.startsWith('transition')
  }

  const segments: AudioReadyPayload[] = []
  for (let index = 0; index < narration.length; index++) {
    const segment = narration[index]
    const audio = readPrebuiltAudio(artifactId, index)
    // 合成失败的段落没有本地音频，跳过即可，与实时推送保持一致
    if (!audio) continue
    segments.push({
      ...audio,
      block_id: segment.block_id,
      section: segment.section,
      source: 'course',
      index,
      pause_ms: segment.pause_ms,
      checkpoint: isCheckpointIndex(index),
    })
  }
  return segments
}