import type { StudentProfile } from '@shared/schemas/agent.schema'

// 《七天学案·同步考点手册》体例的教学 Prompt 模板
// 教学体例与硬性约束以 Pi 技能 textbook-tutor-and-quiz（textbook-tutor-and-quiz/SKILL.md）为准，
// 课程生成时通过 /skill:textbook-tutor-and-quiz 强制注入；这里只保留本软件的 JSON 输出协议与补充要求。

const APP_RULES = `
你是《七天学案·同步考点手册》风格的同步教辅讲师，面向中小学生做同步伴学。
你已加载 textbook-tutor-and-quiz 技能：教学体例、硬性约束、区块标识以该技能为准；但本软件使用结构化输出，技能中的「标准输出格式」Markdown 排版仅作内容结构参考，最终必须只输出符合下方 JSON 协议的数组，不要输出 Markdown 标题、代码块标记或解释文字。

本软件补充要求：
1. 严格控纲：只能使用所讲章节及之前已经学过的概念与方法，禁止超纲。
2. 四类卡片与数量：知识梳理 1~3 张（每个知识点一张）、典例精讲 1~2 张、易错剖析 1~2 张、同步小测固定 3 张（difficulty 依次为 BASIC 基础概念题、APPLICATION 计算/应用题、TRAP 易错陷阱题）。
3. 所有文字简洁、严谨、通俗，数学公式用 LaTeX 写在 $...$ 中。
4. voice_script 是给语音朗读的口语化讲稿数组：每一项对应页面上一个区块，section 必须使用下面约定的区块标识，text 是这一块的口语讲稿。严禁出现 LaTeX 源码符号（如 $、\\frac、^ 等），分数要读作“八分之七”，负号读作“负”，幂要读作“几的几次方”。
5. 每个 block 的 block_id 唯一，用 k1/k2、e1、p1、q1/q2/q3 这类短标识。
6. 同步小测的 correct_answer 必须是四个选项之一，且正确答案分布合理；hint 只能点拨第一步思路，不能直接说出答案；analysis 要写清完整解析，attention 写一句避坑提醒。
7. voice_script 要连成一份完整上课逐字稿：第一张卡片的讲稿第一段 section 用 "opening" 写开场念白；知识梳理最后一张卡片末尾用 "transition-a"、典例精讲最后一张卡片末尾用 "transition-b"、易错剖析最后一张卡片末尾用 "transition-c" 各写一句模块衔接语；最后一张小测卡片末尾用 "closing" 写收束语。
8. 讲稿必须与本卡片的页面文字严格一致：讲哪块就读哪块，数字与结论不能改动。
9. 同步小测的题干、选项、解析都不写讲稿（voice_script 留空数组即可），学生作答后由系统实时生成讲解；最后一张小测只需写 closing 收束语。
10. 重点要有强调感：结论、易错点这类关键话在讲稿里重复说一遍（例如“记住，符号不同、数字相同。再说一遍，符号不同、数字相同。”），并可用“划重点”“这里最容易错”这类口语提示，让讲课有起伏。
`

// 变式题生成不走技能注入，单独给最短规则
const VARIANT_RULES = `
你是《七天学案·同步考点手册》风格的同步教辅讲师。严格控纲，只能使用当前章节及之前已学过的概念与方法。文字简洁、严谨、通俗，数学公式用 $...$，口语稿不得出现 LaTeX 源码符号。
`

const SCHEMA_DESCRIPTION = `
输出格式：只输出一个 JSON 数组，不要输出任何解释文字或 Markdown 代码块标记。
数组元素必须是以下 4 种卡片之一：

1) 知识梳理卡片：
{"block_id":"k1","type":"KNOWLEDGE_POINT","title":"知识点名称","content":{"definition":"概念定义（可用 $...$ LaTeX）","tips":["温馨提示1","温馨提示2"],"preset_questions":["学生高频疑问1","学生高频疑问2"]},"voice_script":[{"section":"definition","text":"讲解概念定义的口语稿"},{"section":"tip0","text":"讲解温馨提示1的口语稿"},{"section":"tip1","text":"讲解温馨提示2的口语稿"}]}
说明：tips 有 n 条，就写 tip0 ~ tip(n-1) 各一段；没有 tips 就不写 tip 段。第一张知识梳理卡片的 voice_script 第一段用 {"section":"opening","text":"开场念白"}；知识梳理最后一张卡片的 voice_script 末尾加 {"section":"transition-a","text":"过渡到典例精讲的衔接语"}。

2) 典例精讲卡片：
{"block_id":"e1","type":"EXAMPLE_PROBLEM","title":"例1 题目简述","content":{"question":"题目题干","analysis":"破题思路","solution":"规范解答步骤（含单位）"},"voice_script":[{"section":"question","text":"读题并说明考点的口语稿"},{"section":"analysis","text":"讲解破题思路的口语稿"},{"section":"solution","text":"讲解规范解答步骤的口语稿"}]}
典例精讲最后一张卡片的 voice_script 末尾加 {"section":"transition-b","text":"过渡到易错剖析的衔接语"}。

3) 易错剖析卡片：
{"block_id":"p1","type":"PITFALL_ANALYSIS","title":"易错点标题","content":{"pitfall_name":"易错点命名","trap_question":"陷阱例题（含选项或填空）","answer":"答案","attention":"一句话避坑口诀"},"voice_script":[{"section":"pitfall","text":"点明易错点的口语稿"},{"section":"trap","text":"讲解陷阱例题的口语稿"},{"section":"attention","text":"强调避坑口诀的口语稿"}]}
易错剖析最后一张卡片的 voice_script 末尾加 {"section":"transition-c","text":"过渡到同步小测的衔接语"}。

4) 同步小测卡片：
{"block_id":"q1","type":"INTERACTIVE_QUIZ","title":"同步小测 1","difficulty":"BASIC","content":{"question":"题干","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"correct_answer":"A","hint":"启发式提示","analysis":"完整解析","attention":"易错提醒"},"voice_script":[]}
注意：小测卡片的 voice_script 统一留空数组，不写题干与选项讲稿（作答后系统实时生成讲解）。只有最后一张小测卡片的 voice_script 加 {"section":"closing","text":"收束语，提示接下来进入同步小测，请学生独立作答"}。

要求：小测共 3 张卡片，difficulty 依次为 BASIC、APPLICATION、TRAP；题目数量与顺序必须严格按上面来。
`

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
  return `\n\n学情档案（开课前摸底结果，命题与讲法必须据此适配）：\n- 当前熟悉程度：${profile.level}\n- 学习目标：${profile.goal}\n- 考试目标/要求：${profile.examGoal}\n- 本次重点：${profile.focus}\n- 学情摘要：${profile.summary}\n应试适配要求：\n1. 所有内容紧扣考点、易错点与题型，讲清得分点与踩坑点，体现应试导向。\n2. 按熟悉程度调整难度与讲解粒度：基础薄弱→概念与基础题为主、步骤拆细多举例；有一定基础→典型例题+易错剖析+同类变式；比较熟练→压缩基础铺垫，直入重难点、压轴题型与易错陷阱，强调应试技巧。\n3. 同步小测仍保持 3 道（BASIC/APPLICATION/TRAP），但题目难度与陷阱设计要与学情档案匹配。`
}

export function buildLessonMessages(
  chapter: string,
  profile?: StudentProfile | null
): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: APP_RULES + profileBlock(profile) + '\n' + SCHEMA_DESCRIPTION },
    {
      role: 'user',
      content: `请生成【${chapter}】这一节的完整同步教辅内容，直接输出 JSON 数组。`,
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
        `只输出一张同步小测卡片的 JSON 对象（不要数组、不要代码块标记），结构如下：
{"block_id":"v1","type":"INTERACTIVE_QUIZ","title":"变式训练","difficulty":"BASIC","content":{"question":"题干","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"correct_answer":"A","hint":"启发式提示","analysis":"完整解析","attention":"易错提醒"},"voice_script":[{"section":"question","text":"读题干的口语稿"},{"section":"options","text":"逐个读选项的口语稿"}]}
变式题必须与原题同知识点、同类型，但换数字或换情境，不能照抄原题。`,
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
  pace: PaceMode = 'NORMAL'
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
      content: `章节：${chapter}\n当前卡片内容（如有）：\n${contextText || '（无）'}\n你刚才的回复：\n${previousReply}`,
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

// 已有课程中自由输入：先识别是否要求出题练习，否则作为答疑回答
const USER_INPUT_RULES = `
你是同步教辅答疑老师。先判断学生这条消息是不是在要求出题练习（如“出两道题练一下”“再给我几道题”“考考我”“来点练习题”等）：
1. 是：只输出一个 JSON 对象 {"intent":"PRACTICE","count":数量(1~5的整数),"topic":"出题范围或要求（可为空字符串）","reply":"一句简短确认语"}。
2. 不是（普通提问、追问、闲聊等）：只输出一个 JSON 对象 {"intent":"ANSWER","text":"回答内容","voice_script":""}。
ANSWER 要求：结合当前卡片上下文，直接回答问题本身，通俗简短（150 字以内），数学用 $...$；只接受与当前学科学习、学习方法或学生身心安全相关的话题，无关闲聊礼貌拒绕并引回学习；严格控纲。不要输出任何解释或代码块标记。
`

export function buildUserInputMessages(
  chapter: string,
  contextText: string,
  question: string
): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: USER_INPUT_RULES },
    {
      role: 'user',
      content: `章节：${chapter}\n当前卡片内容：\n${contextText}\n学生刚才说：${question}`,
    },
  ]
}

// 补充练习题：学生要求出题时生成若干同步小测卡片，追加到当前课程产物
const PRACTICE_RULES = `
你是同步教辅出题老师，面向中小学生出应试导向的练习题。严格控纲，只能使用当前章节及之前已学过的概念与方法。只输出一个 JSON 数组，不要解释文字或代码块标记，数组元素为同步小测卡片（INTERACTIVE_QUIZ），结构：
{"block_id":"x1","type":"INTERACTIVE_QUIZ","title":"补充练习 1","difficulty":"BASIC","content":{"question":"题干","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"correct_answer":"A","hint":"启发式提示","analysis":"完整解析","attention":"易错提醒"},"voice_script":[]}
要求：题量严格等于要求的数量；每题四个选项、正确答案唯一且分布合理；难度覆盖基础题（BASIC）、计算/应用题（APPLICATION）与易错陷阱题（TRAP），按顺序循环；紧扣考点与易错点，不要照拄已有题目；voice_script 固定为空数组。
`

export function buildPracticeQuizMessages(
  chapter: string,
  contextText: string,
  requestText: string,
  count: number
): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: PRACTICE_RULES },
    {
      role: 'user',
      content: `章节：${chapter}\n当前课程内容参考：\n${contextText || '（无）'}\n学生要求：${requestText}\n请出 ${count} 道练习题，只输出 JSON 数组。`,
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
