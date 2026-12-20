import type { LessonBlock, InteractiveQuizBlock } from '@shared/schemas/lesson.schema'

// 区块标签的口语化说法：页面显示区块标签，朗读时也点出来，讲稿才连贯
const SECTION_LABELS: Record<string, string> = {
  definition: '概念定义：',
  analysis: '解析：',
  solution: '解答：',
  attention: '注意：',
}

// 各区块播完后的停顿毫秒数：重点/易错处停顿长一些，形成课堂节奏
const PAUSE_BY_SECTION: Record<string, number> = {
  opening: 500,
  definition: 500,
  analysis: 350,
  solution: 350,
  pitfall: 400,
  trap: 350,
  attention: 600,
  options: 300,
  closing: 400,
}

export function pauseAfterMs(section: string): number {
  if (section.startsWith('transition')) return 500
  if (/^tip\d+$/.test(section)) return 350
  return PAUSE_BY_SECTION[section] ?? 350
}

// 念白与衔接语本身已经完整，原样朗读
export function isNarrationSection(section: string): boolean {
  return section === 'opening' || section === 'closing' || section.startsWith('transition')
}

function sectionLabel(section: string): string {
  const tip = /^tip(\d+)$/.exec(section)
  if (tip) return `温馨提示${Number(tip[1]) + 1}：`
  return SECTION_LABELS[section] ?? ''
}

// 组装朗读文本：卡片第一段带上卡片标题，区块前带上区块标签；页面显示文字保持不变
export function buildSpeechText(
  block: LessonBlock | InteractiveQuizBlock,
  section: string,
  text: string,
  isFirstOfBlock: boolean
): string {
  if (isNarrationSection(section)) return text.trim()
  const parts: string[] = []
  const title = 'title' in block ? block.title : ''
  if (isFirstOfBlock && title) parts.push(`我们来看${title}。`)
  const label = sectionLabel(section)
  const trimmed = text.trim()
  // 讲稿正文已经自带同样说法时不重复添加
  if (label && !trimmed.startsWith(label) && !trimmed.startsWith(label.replace(/：$/, ''))) {
    parts.push(label)
  }
  parts.push(trimmed)
  return parts.join('')
}
