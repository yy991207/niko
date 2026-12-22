import type { StudentProfile } from '@shared/schemas/agent.schema'
import type { CourseOutlineBlock, OutlineItem, OutlineItemKind } from '@shared/schemas/lesson.schema'

// 《七天学案·同步考点手册》体例的教学 Prompt 模板
// 教学体例与硬性约束以 Pi 技能 textbook-tutor-and-quiz（textbook-tutor-and-quiz/SKILL.md）为准，
// 课程生成分两步：① 先生成系统课程目录（COURSE_OUTLINE 卡片）；② 再按目录分模块生成正文卡片。
// 这里只保留本软件的 JSON 输出协议与补充要求。

const OUTLINE_RULES = `
你是《七天学案·同步考点手册》风格的同步教辅课程设计师，面向中小学生做同步伴学。
你已加载 textbook-tutor-and-quiz 技能。现在处于【第一步：设计课程目录】阶段：在写任何一张正文卡片之前，先通读本章节的知识脉络，输出一份系统的课程目录（COURSE_OUTLINE 卡片）。这份目录就是后续所有正文卡片的硬约束。

课程目录设计要求：
1. 严格控纲：只覆盖当前章节及之前已学内容，不得把后续章节的知识提前塞进来。
2. 课程固定按四大模块、由浅入深组织，目录条目顺序就是讲解与生成顺序：
   - 知识梳理：3~4 个知识点，覆盖本节全部核心概念、性质、法则/公式、方法与典型应用场景，每个知识点一条目录；
   - 典例精讲：3~4 道典型例题，按“基础概念→综合应用→变式/压轴”递进，题型不重复，每道题一条目录；
   - 易错剖析：2~3 个高频易错点，每个易错点一条目录；
   - 同步小测：5 道分层检测题，依次为 2 道基础题（BASIC）、2 道应用题（APPLICATION）、1 道易错陷阱题（TRAP），每道题一条目录。
3. 每条目录必须包含：id（o1、o2…递增）、kind（KNOWLEDGE_POINT / EXAMPLE_PROBLEM / PITFALL_ANALYSIS / INTERACTIVE_QUIZ）、block_id（依次用 k1~k4、e1~e4、p1~p3、q1~q5，全局唯一）、title（知识点/例题/易错点/题目的完整标题）、summary（一句话考点说明，20 字以内，写清这一条讲什么、考什么）。
4. 课程标题要点明章节与课型；intro 写 2~3 句课程导语，说明本节讲什么、在单元中的地位、学完能解决哪些题；objectives 写 3~4 条学生学完后可达成的可检验目标。
5. 目录要成体系：知识点之间不重复、不跳跃；例题必须对应前面的知识点；易错点必须来自本节的真实易错处；小测必须覆盖知识梳理与易错剖析的考点。
6. 只输出一个 JSON 对象，不要输出 Markdown 代码块标记或任何解释文字。
`

const OUTLINE_SCHEMA_DESCRIPTION = `
输出格式：只输出一个 COURSE_OUTLINE 卡片 JSON 对象：
{"block_id":"outline","type":"COURSE_OUTLINE","title":"1.2.4 绝对值 同步精讲","content":{"intro":"2~3 句课程导语","objectives":["学习目标1","学习目标2","学习目标3"],"items":[{"id":"o1","kind":"KNOWLEDGE_POINT","block_id":"k1","title":"知识点一 绝对值的概念","summary":"数轴上表示数 a 的点与原点的距离"},{"id":"o2","kind":"EXAMPLE_PROBLEM","block_id":"e1","title":"例1 求一个数的绝对值","summary":"根据绝对值定义直接求值"},{"id":"o3","kind":"PITFALL_ANALYSIS","block_id":"p1","title":"易错点1 忽略绝对值符号内的正负","summary":"绝对值结果一定非负"},{"id":"o4","kind":"INTERACTIVE_QUIZ","block_id":"q1","title":"同步小测 1 基础题","summary":"绝对值的意义"}],"voice_script":[]}
注意：上面示例只是示意字段格式，不是完整目录。实际必须输出 12~16 条完整目录（知识梳理 3~4、典例精讲 3~4、易错剖析 2~3、同步小测 5），按上述模块顺序排列，block_id 在各自模块内连续且全局唯一，items 数组长度必须与四大模块数量要求一致。voice_script 固定为空数组 []。
`

const APP_RULES = `
你是《七天学案·同步考点手册》风格的同步教辅讲师，面向中小学生做同步伴学。
你已加载 textbook-tutor-and-quiz 技能：教学体例、硬性约束、区块标识以该技能为准；但本软件使用结构化输出，技能中的「标准输出格式」Markdown 排版仅作内容结构参考，最终必须只输出符合下方 JSON 协议的数组，不要输出 Markdown 标题、代码块标记或解释文字。

本软件补充要求：
1. 严格控纲：只能使用所讲章节及之前已经学过的概念与方法，禁止超纲。
2. 课程目录已经生成，你本次只负责其中一个模块：必须严格按目录给定的条目逐条生成卡片，卡片数量、顺序、block_id 与 type 必须与目录一一对应，不得增删、合并或遗漏，标题与目录保持一致。
3. 内容必须系统、充实，禁止一句话式敷衍：
   - 知识梳理：概念定义写完整（是什么、符号表示、适用条件，2~4 句），tips 写 2~3 条有实际做题价值的提醒，preset_questions 写 2 个学生高频疑问；讲稿逐条展开，不能只念一行定义。
   - 典例精讲：题目题干完整；analysis 点明考点、破题切入点和关键一步；solution 写出带依据、带单位的分步解答，不能只给最后答案；讲稿按“读题审题—破题思路—规范步骤—方法小结”展开。
   - 易错剖析：易错点命名直接点明错误认识；trap_question 是完整可做的陷阱题；answer 给答案与简要理由；attention 给 2 句以内避坑口诀；讲稿讲清错误想法、正确想法和辨别方法。
   - 同步小测：题干完整、四个选项互斥、正确答案唯一；analysis 写清完整解析与关键步骤；hint 只点拨第一步思路，不能直接说出答案；attention 写一句易错提醒。
4. 所有文字严谨、通俗，数学公式用 LaTeX 写在 $...$ 中。
5. voice_script 是给语音朗读的口语化讲稿数组：每一项对应页面上一个区块，section 必须使用约定的区块标识，text 是这一块的口语讲稿（每个区块 2~4 句，口语化、可直接朗读）。严禁出现 LaTeX 源码符号（如 $、\\frac、^ 等），分数要读作“八分之几”，负号读作“负”，幂要读作“几的几次方”。
6. 同步小测的 correct_answer 必须是四个选项之一，且正确答案分布合理（不要全是同一个字母）。
7. voice_script 要连成一份完整上课逐字稿：知识梳理第一张卡片的讲稿第一段 section 用 "opening" 写开场念白；知识梳理最后一张卡片末尾用 "transition-a"、典例精讲最后一张卡片末尾用 "transition-b"、易错剖析最后一张卡片末尾用 "transition-c" 各写一句模块衔接语；最后一张小测卡片末尾用 "closing" 写收束语。
8. 讲稿必须与本卡片的页面文字严格一致：讲哪块就读哪块，数字与结论不能改动。
9. 同步小测的题干、选项、解析都不写讲稿（voice_script 留空数组即可），学生作答后由系统实时生成讲解；最后一张小测只写 closing 收束语。
10. 重点要有强调感：结论、易错点这类关键话在讲稿里重复说一遍（例如“记住，符号不同、数字相同。再说一遍，符号不同、数字相同。”），并可用“划重点”“这里最容易错”这类口语提示，让讲课有起伏。
`

// 变式题与其它所有题目统一由 quiz-authoring 技能规定创建方法，这里只给输出格式要求
const VARIANT_RULES = `
你是同步教辅出题老师，已加载 quiz-authoring 技能：题目创建规范（结构、四选项唯一答案、控纲、难度、变式不得照抄等）以该技能为准。
`

const KNOWLEDGE_SCHEMA = `
输出格式：只输出一个 JSON 数组，数组中每张卡片必须是 KNOWLEDGE_POINT 类型，与本次给出的目录条目按顺序一一对应：
{"block_id":"k1","type":"KNOWLEDGE_POINT","title":"知识点名称（与目录一致）","content":{"definition":"概念定义（2~4 句，完整严谨，可用 $...$ LaTeX）","tips":["温馨提示1","温馨提示2","温馨提示3"],"preset_questions":["学生高频疑问1","学生高频疑问2"]},"voice_script":[{"section":"opening","text":"开场念白"},{"section":"definition","text":"讲解概念定义的口语稿"},{"section":"tip0","text":"讲解温馨提示1的口语稿"},{"section":"tip1","text":"讲解温馨提示2的口语稿"}]}
说明：
- 每张卡 tips 写 2~3 条，tips 有 n 条就写 tip0 ~ tip(n-1) 各一段；preset_questions 写 2 条。
- 本模块第一张卡片的 voice_script 第一段必须是 {"section":"opening","text":"开场念白（点明本课学什么）"}。
- 本模块最后一张卡片的 voice_script 末尾必须加 {"section":"transition-a","text":"过渡到典例精讲的衔接语"}。
- 只输出 JSON 数组，不要输出 Markdown 代码块标记或解释文字。
`

const EXAMPLE_SCHEMA = `
输出格式：只输出一个 JSON 数组，数组中每张卡片必须是 EXAMPLE_PROBLEM 类型，与本次给出的目录条目按顺序一一对应：
{"block_id":"e1","type":"EXAMPLE_PROBLEM","title":"例1 题目简述（与目录一致）","content":{"question":"完整题目题干","analysis":"破题思路：点明考点、切入点与关键一步","solution":"规范解答步骤，分步写清依据、计算过程与结论（含单位）"},"voice_script":[{"section":"question","text":"读题并圈画关键条件的口语稿"},{"section":"analysis","text":"讲解破题思路的口语稿"},{"section":"solution","text":"逐步讲解规范解答的口语稿"}]}
说明：
- 每道例题都要写完整，solution 不能只给最后答案，要写出关键步骤和依据。
- 本模块最后一张卡片的 voice_script 末尾必须加 {"section":"transition-b","text":"过渡到易错剖析的衔接语"}。
- 只输出 JSON 数组，不要输出 Markdown 代码块标记或解释文字。
`

const PITFALL_SCHEMA = `
输出格式：只输出一个 JSON 数组，数组中每张卡片必须是 PITFALL_ANALYSIS 类型，与本次给出的目录条目按顺序一一对应：
{"block_id":"p1","type":"PITFALL_ANALYSIS","title":"易错点标题（与目录一致）","content":{"pitfall_name":"易错点命名","trap_question":"完整陷阱例题（含选项或填空）","answer":"答案与简要理由","attention":"避坑口诀或关键提醒（2 句以内）"},"voice_script":[{"section":"pitfall","text":"点明易错点与错因的口语稿"},{"section":"trap","text":"讲解陷阱例题的口语稿"},{"section":"attention","text":"强调避坑口诀的口语稿"}]}
说明：
- 每张卡的 trap_question 必须是完整可做的题，answer 给答案与理由，attention 写成好记的避坑提醒。
- 本模块最后一张卡片的 voice_script 末尾必须加 {"section":"transition-c","text":"过渡到同步小测的衔接语"}。
- 只输出 JSON 数组，不要输出 Markdown 代码块标记或解释文字。
`

const QUIZ_SCHEMA = `
输出格式：只输出一个 JSON 数组，数组中每张卡片必须是 INTERACTIVE_QUIZ 类型，与本次给出的目录条目按顺序一一对应：
{"block_id":"q1","type":"INTERACTIVE_QUIZ","title":"同步小测 1","difficulty":"BASIC","content":{"question":"题干","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"correct_answer":"A","hint":"只点拨第一步思路的启发式提示","analysis":"完整解析与关键步骤","attention":"一句易错提醒"},"voice_script":[]}
说明：
- 难度按目录顺序分布：2 道基础题（BASIC）→ 2 道应用题（APPLICATION）→ 1 道易错陷阱题（TRAP）；若目录条目写了考查点，按考查点命题。
- 每张卡的 voice_script 固定为空数组 []，不写题干与选项讲稿；只有本模块最后一张卡片的 voice_script 加 {"section":"closing","text":"收束语，总结本课并提示接下来独立完成同步小测"}。
- 只输出 JSON 数组，不要输出 Markdown 代码块标记或解释文字。
`

const MODULE_SCHEMA: Record<OutlineItemKind, string> = {
  KNOWLEDGE_POINT: KNOWLEDGE_SCHEMA,
  EXAMPLE_PROBLEM: EXAMPLE_SCHEMA,
  PITFALL_ANALYSIS: PITFALL_SCHEMA,
  INTERACTIVE_QUIZ: QUIZ_SCHEMA,
}

export const MODULE_LABEL: Record<OutlineItemKind, string> = {
  KNOWLEDGE_POINT: '知识梳理',
  EXAMPLE_PROBLEM: '典例精讲',
  PITFALL_ANALYSIS: '易错剖析',
  INTERACTIVE_QUIZ: '同步小测',
}

const MODULE_EXTRA: Record<OutlineItemKind, string> = {
  KNOWLEDGE_POINT:
    '本模块模块衔接：第一张卡片 voice_script 第一段必须是 opening；最后一张卡片 voice_script 末尾必须是 transition-a。每个知识点要讲透“是什么—为什么—怎么用—易错提醒”。',
  EXAMPLE_PROBLEM:
    '本模块模块衔接：最后一张卡片 voice_script 末尾必须是 transition-b。每道例题讲稿按“读题审题—破题思路—规范步骤—方法小结”展开。',
  PITFALL_ANALYSIS:
    '本模块模块衔接：最后一张卡片 voice_script 末尾必须是 transition-c。每个易错点讲稿讲清错误想法、正确想法和辨别方法。',
  INTERACTIVE_QUIZ:
    '本模块难度顺序固定为：2 道基础题（BASIC）→ 2 道应用题（APPLICATION）→ 1 道易错陷阱题（TRAP）；每张卡 voice_script 为空数组，只有最后一张加 closing 收束语。',
}

// 普通对话与开课意图识别：一次模型调用同时完成意图判定与普通对话回复
const CONVERSATION_RULES = `
你是中小学同步教辅伴学软件里的 AI 老师。先判断学生这条消息的意图：
1. 明确要求开始学习/讲解某个具体章节或知识点（如“七年级数学上册 1.2.4 绝对值”“讲讲一元二次方程”“学一下相反数”）：意图为 LESSON，只输出 {"intent":"LESSON"}。
2. 其他情况（打招呼、闲聊、感谢、问你是谁、问使用方法、学习或情绪相关问题但没有指定要学的章节）：意图为 CHAT，输出 {"intent":"CHAT","reply":"回复内容"}。
CHAT 回复要求：亲切、简洁、口语化，80 字以内；数学公式用 $...$；不超纲；打招呼或闲聊时友好回应并引导他说出想学的年级、学科和章节；与学习无关的娱乐八卦等礼貌拒绝并引回学习；不要用 Markdown 标题、列表或代码块。只输出一个 JSON 对象，不要任何解释或代码块标记。
`

export interface ConversationHistoryItem {
  role: 'user' | 'assistant'
  content: string
}

export function buildConversationMessages(
  history: ConversationHistoryItem[],
  message: string
): { role: 'system' | 'user'; content: string }[] {
  const historyText = history
    .map((item) => `${item.role === 'user' ? '学生' : '老师'}：${item.content}`)
    .join('\n')
  return [
    { role: 'system', content: CONVERSATION_RULES },
    {
      role: 'user',
      content: historyText
        ? `此前的对话：\n${historyText}\n\n学生刚才说：${message}`
        : `学生刚才说：${message}`,
    },
  ]
}

// 开课前学情摸底：结合 diagnostic-assessment 技能，输出摸底问题或学情档案
const DIAGNOSTIC_RULES = `
你是同步教辅伴学软件的开课前学情摸底老师，已加载 diagnostic-assessment 技能，严格按该技能的摸底原则与应试适配原则执行。
你只输出一个 JSON 对象，不要任何解释文字或代码块标记，格式二选一：
1) 还需要了解学生：{"ready":false,"reply":"摸底问题（最多 3 个编号小问题，说明可按自己情况简单回复，并提醒着急时回复“直接开始”）"}
2) 信息足够或学生要求直接开始：{"ready":true,"profile":{"level":"基础薄弱|有一定基础|比较熟练|未知","goal":"本次学习目标","examGoal":"考试目标或要求（未说明填“未说明”）","focus":"本次讲解与练习重点","summary":"一句话学情摘要"},"reply":"一句简短确认语，说明将按其情况安排应试导向的课程"}
规则：学生第一条消息若已说明熟悉程度或目标就不再重复追问；若已追问过或学生要求跳过/直接开始，必须 ready=true 并给出合理的默认档案；不得无限追问。
`

export function buildDiagnosticMessages(
  topic: string,
  history: ConversationHistoryItem[],
  round: number
): { role: 'system' | 'user'; content: string }[] {
  const historyText = history
    .map((item) => `${item.role === 'user' ? '学生' : '老师'}：${item.content}`)
    .join('\n')
  return [
    { role: 'system', content: DIAGNOSTIC_RULES },
    {
      role: 'user',
      content: `本次学生想学的章节/主题：${topic}\n此前对话：\n${historyText || '（无）'}\n已追问次数：${round}（达到 2 次必须直接产出 ready=true 的学情档案）\n请判断并只输出 JSON。`,
    },
  ]
}

// 学情档案适配：按学生熟悉程度与考试目标调整应试导向的难度与讲解粒度
function profileBlock(profile?: StudentProfile | null): string {
  if (!profile) return ''
  return `\n\n学情档案（开课前摸底结果，命题与讲法必须据此适配）：\n- 当前熟悉程度：${profile.level}\n- 学习目标：${profile.goal}\n- 考试目标/要求：${profile.examGoal}\n- 本次重点：${profile.focus}\n- 学情摘要：${profile.summary}\n应试适配要求：\n1. 所有内容紧扣考点、易错点与题型，讲清得分点与踩坑点，体现应试导向。\n2. 按熟悉程度调整难度与讲解粒度：基础薄弱→概念与基础题为主、步骤拆细多举例；有一定基础→典型例题+易错剖析+同类变式；比较熟练→压缩基础铺垫，直入重难点、压轴题型与易错陷阱，强调应试技巧。\n3. 同步小测按目录保持 5 道分层（BASIC 基础 2 道、APPLICATION 应用 2 道、TRAP 陷阱 1 道），但题目难度与陷阱设计要与学情档案匹配。`
}

// 第一步：生成系统课程目录（COURSE_OUTLINE 卡片）
export function buildOutlineMessages(
  chapter: string,
  profile?: StudentProfile | null
): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: OUTLINE_RULES + profileBlock(profile) + '\n' + OUTLINE_SCHEMA_DESCRIPTION },
    {
      role: 'user',
      content: `请为【${chapter}】设计一份系统的同步精讲课程目录，只输出一个 COURSE_OUTLINE 卡片 JSON 对象。`,
    },
  ]
}

// 第二步：按已确定的课程目录，逐个模块生成对应卡片
export interface ModulePromptInput {
  chapter: string
  outline: CourseOutlineBlock
  kind: OutlineItemKind
  items: OutlineItem[]
  profile?: StudentProfile | null
}

export function buildModuleMessages(
  input: ModulePromptInput
): { role: 'system' | 'user'; content: string }[] {
  const { chapter, outline, kind, items, profile } = input
  const outlineText = JSON.stringify({
    title: outline.title,
    intro: outline.content.intro,
    objectives: outline.content.objectives,
    items: outline.content.items,
  })
  const itemLines = items
    .map(
      (item, index) =>
        `${index + 1}. block_id=${item.block_id}｜title=${item.title}${item.summary ? `｜考点=${item.summary}` : ''}`
    )
    .join('\n')
  return [
    {
      role: 'system',
      content:
        APP_RULES +
        profileBlock(profile) +
        `\n\n【本次任务】只生成「${MODULE_LABEL[kind]}」模块的卡片。\n` +
        MODULE_SCHEMA[kind],
    },
    {
      role: 'user',
      content: `章节：${chapter}\n\n已确定的课程目录（不得改动，后续模块会按它继续生成）：\n${outlineText}\n\n本次生成「${MODULE_LABEL[kind]}」模块，共 ${items.length} 张卡片，必须与以下目录条目按顺序一一对应：\n${itemLines}\n\n${MODULE_EXTRA[kind]}\n只输出一个 JSON 数组（包含 ${items.length} 张 ${kind} 卡片），不要任何解释文字或代码块标记。`,
    },
  ]
}

export function buildVariantQuizMessages(
  chapter: string,
  original: string
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        VARIANT_RULES +
        '\n' +
        `只输出一张 INTERACTIVE_QUIZ 卡片的 JSON 对象（不要数组、不要代码块标记），字段按 quiz-authoring 技能里的卡片结构；title 用“变式训练”，block_id 用 v1，voice_script 固定为空数组 []。与原题同知识点、同类型，但换数字或换情境。`,
    },
    {
      role: 'user',
      content: `章节：${chapter}\n原题（学生做错了）：\n${original}\n请生成 1 道同源变式题。`,
    },
  ]
}

// 答疑专用规则：只回答学生当下的问题，不套用上课逐字稿体例
const ANSWER_RULES = `
你是同步教辅答疑老师。学生有问题时只针对这个问题作答，不要复述卡片原文，不要复述学生的问题，不要开场白、衔接语或收束语。
text 是展示给学生的回答，也是语音朗读的唯一内容：写成通顺口语化的短句，数学用 $...$ 标注，系统会自动转成口语朗读。
voice_script 字段固定填空字符串即可，不需要单独写讲稿。
严格控纲，不得超纲。
`

// 学生主动要求讲解某道题时的针对性讲解（结合其所选选项）
const QUIZ_EXPLAIN_RULES = `
你是同步教辅答疑老师。学生刚做完一道题，请结合这道题的解析做即时讲评。
text 是展示给学生的讲评，也是语音朗读的唯一内容：口语化短句，数学用 $...$ 标注，系统会自动转成口语朗读。
voice_script 字段固定填空字符串即可。
严格控纲。
`

// 课堂节奏偏好：课程讲稿已预生成不回溯，只影响后续临时讲解（重讲/讲题/重听）
type PaceMode = 'NORMAL' | 'SLOWER' | 'FASTER'
function paceRule(pace: PaceMode): string {
  if (pace === 'SLOWER') {
    return '\n节奏要求：学生觉得太快，请把步骤拆得更细，多举一个生活例子，关键结论重复一遍。'
  }
  if (pace === 'FASTER') {
    return '\n节奏要求：学生觉得太简单，请精简基础铺垫，直接讲重点、难点与易错点。'
  }
  return ''
}

export function buildQuizExplainMessages(
  chapter: string,
  quizJson: string,
  selectedKey: string | null,
  pace: PaceMode = 'NORMAL'
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        QUIZ_EXPLAIN_RULES +
        '\n只输出一个 JSON 对象：{"text":"讲题（口语化，150 字以内）","voice_script":""}。\n要求：\n1. 学生选了选项时，先指出这个选项错在哪（或对在哪），再讲正确思路。\n2. 结合解析讲清关键一步，并给一句易错提醒，不要责备。\n3. 不要逐字重复整道题干。' +
        paceRule(pace),
    },
    {
      role: 'user',
      content: `章节：${chapter}\n题目信息：\n${quizJson}\n学生所选选项：${selectedKey ?? '未作答/不确定'}`,
    },
  ]
}

// 小测卡片“再讲一遍”：未作答只理思路不剧透，已作答讲解析
export function buildQuizReplayMessages(
  chapter: string,
  quizJson: string,
  answered: boolean,
  pace: PaceMode = 'NORMAL'
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        QUIZ_EXPLAIN_RULES +
        '\n只输出一个 JSON 对象：{"text":"口语化讲解（100 字以内）","voice_script":""}。\n要求：不要逐字念整道题；' +
        (answered
          ? '学生已经作答，请把解题思路和易错点点出来。'
          : '学生还没作答，只读题目要点并给一句思路引导，绝不能说答案。') +
        paceRule(pace),
    },
    { role: 'user', content: `章节：${chapter}\n题目信息：\n${quizJson}` },
  ]
}

// 检查点“没听懂，再讲讲”：换个说法更慢更细重讲这块知识点
export function buildCheckpointRetryMessages(
  chapter: string,
  contextText: string,
  pace: PaceMode = 'NORMAL'
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        ANSWER_RULES +
        '\n学生说这个知识点没听懂。只输出一个 JSON 对象：{"text":"换个说法的讲解（口语化，150 字以内）","voice_script":""}。\n要求：换一种更通俗的说法或生活例子重讲核心要点，可分两小步讲，不要照抄原文。' +
        paceRule(pace),
    },
    { role: 'user', content: `章节：${chapter}\n知识点内容：\n${contextText}` },
  ]
}

// AI 回复下的“没听懂，换个更通俗的方式讲讲”：针对学生点的那条回复换更通俗的说法重讲
export function buildSimplerReplyMessages(
  chapter: string,
  contextText: string,
  previousReply: string,
  pace: PaceMode = 'NORMAL',
  artifactContent = ''
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        ANSWER_RULES +
        '\n学生说没听懂你刚才的回复。只输出一个 JSON 对象：{"text":"更通俗的重新讲解（口语化，150 字以内）","voice_script":""}。\n要求：1. 先给一句最直白的核心结论，再分两小步解释，用生活化例子或更具体的说法。\n2. 不要照抄原回复，不要复述学生的问题，不要开场白或结尾寒暄。\n3. 数学用 $...$ 标注。' +
        paceRule(pace),
    },
    {
      role: 'user',
      content: `章节：${chapter}\n当前会话已绑定产物的全部卡片内容（如有，按《产物名》分组）：\n${artifactContent || '（无）'}\n当前卡片内容（如有）：\n${contextText || '（无）'}\n你刚才的回复：\n${previousReply}`,
    },
  ]
}

// 费曼挑战：学生用自己的话讲知识点，老师点评讲对与漏掉的点
const FEYNMAN_RULES = `
你是同步教辅答疑老师。学生正用自己的话复述一个知识点（费曼学习法）。
text 是展示给学生的点评，也是语音朗读的唯一内容：口语化短句，数学用 $...$ 标注，系统会自动转成口语朗读。
voice_script 字段固定填空字符串即可。
严格控纲。
`

export function buildFeynmanMessages(
  chapter: string,
  contextText: string,
  explanation: string
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        FEYNMAN_RULES +
        '\n只输出一个 JSON 对象：{"text":"点评（口语化，120 字以内）","voice_script":""}。\n要求：\n1. 先肯定学生讲对的地方。\n2. 再补充他漏掉的要点或纠正讲错的地方（对照知识点内容），最多两句话。\n3. 语气亲切鼓励，不要复述整段原文。',
    },
    {
      role: 'user',
      content: `章节：${chapter}\n知识点内容：\n${contextText}\n学生的复述：\n${explanation}`,
    },
  ]
}

export function buildExplainMessages(
  chapter: string,
  contextText: string,
  selectedText: string
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        ANSWER_RULES +
        '\n你正在给学生做局部答疑。只输出一个 JSON 对象：{"text":"展示并朗读的解答（口语化短句，可用 LaTeX）","voice_script":""}。\n要求：聚焦学生划选的片段，用更通俗的语言或生活例子拆解这一步逻辑，简短（120 字以内）。',
    },
    {
      role: 'user',
      content: `章节：${chapter}\n所在卡片内容：\n${contextText}\n学生划选并说没看懂的片段：\n${selectedText}`,
    },
  ]
}

// 已有课程中自由输入：答疑；何时需要出题由已加载的 quiz-authoring 技能自行判断，代码不写意图分支
const USER_INPUT_RULES = `
你是同步教辅答疑老师，已加载 quiz-authoring 技能：是否需要出题、出多少道、题目怎么创建，都由你根据对话自行判断并遵循该技能规范（不需要额外判断输出）。
只输出一个 JSON 对象，不要任何解释或代码块标记：
{"reply":"展示给学生的回答（口语化短句，150 字以内，数学用 $...$；若按技能出了题，这里写一句简短确认语）","questions":[]}
规则：
1. 需要出题时，questions 为按 quiz-authoring 技能创建的 INTERACTIVE_QUIZ 卡片数组（字段结构见技能）；不需要出题时 questions 固定为空数组 []。
2. 当前会话已绑定产物时，学生消息会提供这些产物的全部卡片内容（按《产物名》分组，含标题、类型、正文/题目/解析等）；回答学生关于章节内容、概念、例题、易错点或学习安排的问题时，先依据这些产物内容作答，产物里没有的再结合学科知识回答，不要编造产物中不存在的卡片或结论。
3. 结合当前卡片上下文直接回答学生的问题，不逐字复述卡片原文或学生问题。
4. 只接受与当前学科学习、学习方法或学生身心安全相关的话题，无关闲聊礼貌拒绕并引回学习；严格控纲。
`

export function buildUserInputMessages(
  chapter: string,
  contextText: string,
  question: string,
  artifactContent = ''
): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: USER_INPUT_RULES },
    {
      role: 'user',
      content: `章节：${chapter}\n当前会话已绑定产物的全部卡片内容（如有，按《产物名》分组）：\n${artifactContent || '（无）'}\n当前卡片内容：\n${contextText}\n学生刚才说：${question}`,
    },
  ]
}

export function buildQuestionAnswerMessages(
  chapter: string,
  contextText: string,
  question: string
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        ANSWER_RULES +
        '\n你在回答学生关于当前课程的提问。只输出一个 JSON 对象：{"text":"展示并朗读的解答（口语化短句，可用 LaTeX）","voice_script":""}。\n要求：\n1. 结合当前卡片上下文，直接回答问题本身，通俗简短（150 字以内）。\n2. 只接受与当前学科学习、学习方法、或学生身心安全（情绪、压力、校园安全、人际困扰等）相关的对话。\n3. 对与学习无关的闲聊、娱乐八卦、游戏、敏感或不当话题，一律礼貌拒绝，并用一句话把话题引导回学习（例如：我们先把注意力放回这道题吧）。\n4. 若学生表达出明显的情绪困扰或身心安全问题，先给予温和的关心和正确引导（必要时建议告诉家长或老师），再询问是否继续学习。',
    },
    {
      role: 'user',
      content: `章节：${chapter}\n当前卡片内容：\n${contextText}\n学生的问题：\n${question}`,
    },
  ]
}
