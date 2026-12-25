import type { StudentProfile } from '@shared/schemas/agent.schema'
import type { CourseOutlineBlock, OutlineItem, OutlineItemKind } from '@shared/schemas/lesson.schema'

// 教学提示词模板：规则文本一律放在技能目录（textbook-tutor-and-quiz / diagnostic-assessment / quiz-authoring / lecture），
// 这里只保留本软件的 JSON 输出协议、动态数据拼接（章节、目录、学情档案、历史对话等）与少量条件片段。

import { getSkillFile, isSkillEnabled } from '../services/skills'

// 读取讲课技能（lecture 技能的 rules/*.md）里指定场景的规则文本，实时从数据库读；lecture 技能被关闭时返回空串
function lectureRule(name: string): string {
  if (!isSkillEnabled('lecture')) return ''
  return getSkillFile('lecture', `rules/${name}.md`).trim()
}

// 拼接技能规则与代码内协议：技能被关闭时规则为空串，JSON 输出协议照常保留（协议属于代码，不随技能关闭丢失）
function withProtocol(rule: string, protocol: string): string {
  return rule ? `${rule}\n${protocol}` : protocol
}

const OUTLINE_SCHEMA_DESCRIPTION = `
输出格式：只输出一个 COURSE_OUTLINE 卡片 JSON 对象：
{"block_id":"outline","type":"COURSE_OUTLINE","title":"1.2.4 绝对值 同步精讲","content":{"intro":"2~3 句课程导语","objectives":["学习目标1","学习目标2","学习目标3"],"items":[{"id":"o1","kind":"KNOWLEDGE_POINT","block_id":"k1","title":"知识点一 绝对值的概念","summary":"数轴上表示数 a 的点与原点的距离"},{"id":"o2","kind":"EXAMPLE_PROBLEM","block_id":"e1","title":"例1 求一个数的绝对值","summary":"根据绝对值定义直接求值"},{"id":"o3","kind":"PITFALL_ANALYSIS","block_id":"p1","title":"易错点1 忽略绝对值符号内的正负","summary":"绝对值结果一定非负"},{"id":"o4","kind":"INTERACTIVE_QUIZ","block_id":"q1","title":"同步小测 1 基础题","summary":"绝对值的意义"}],"voice_script":[]}
注意：上面示例只是示意字段格式，不是完整目录。实际必须输出 12~16 条完整目录（知识梳理 3~4、典例精讲 3~4、易错剖析 2~3、同步小测 5），按上述模块顺序排列，block_id 在各自模块内连续且全局唯一，items 数组长度必须与四大模块数量要求一致。voice_script 固定为空数组 []。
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

// A2UI 输出协议：模型用 ```a2ui 围栏输出声明式 JSON，前端渲染为原生组件（含 Table 表格）
const A2UI_PROTOCOL = `
界面渲染协议（A2UI）：
当回复中需要展示表格、对比、清单卡片等结构化内容，或需要用户作答（试卷/练习/填空）时，除了必要文字说明外，用 \`\`\`a2ui 围栏输出一个完整的 JSON 消息，前端会渲染成原生界面，不要在围栏里写解释文字：
\`\`\`a2ui
{"version":"1.0","createSurface":{"surfaceId":"s1","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","components":[{"id":"root","component":"Column","children":["title","table"]},{"id":"title","component":"Text","text":"标题"},{"id":"table","component":"Table","caption":"可选标题","columns":["列1","列2"],"rows":[["值1","值2"],["值3","值4"]]}]}}
\`\`\`
可用组件：Column、Row、Card、Text、List、Divider、Button、TextField、ChoicePicker、CheckBox 以及自定义 Table（columns 为列头字符串数组，rows 为字符串二维数组，caption 可选）。
交互表单（用户可作答 + 提交）：
- 答案存在 dataModel 里（在 createSurface 里写 "dataModel":{"answers":{...}}），输入组件用 {"@path":"/answers/q1"} 绑定，用户填写/选择会自动写回。
- 选择题用 ChoicePicker（"variant":"mutuallyExclusive"、"displayStyle":"chips"，options 每项 {label,value}，value 绑定到初始值为 [] 的路径）；填空/解答用 TextField（长解答加 "variant":"longText"）；题干用 Text 或 Table。
- 提交按钮用 Button（"variant":"primary"，child 指向一个 Text 组件），action 写事件：{"event":{"name":"submit_exam","context":{"操作":"提交《××》试卷答案","第1题":{"@path":"/answers/q1"},...}}}，context 的键写成用户能看懂的中文标签，值用 @path 绑定答案。
交互表单示例：
\`\`\`a2ui
{"version":"1.0","createSurface":{"surfaceId":"form1","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","dataModel":{"answers":{"q1":"","q2":[]}},"components":[{"id":"root","component":"Column","children":["q1","q2","submit"]},{"id":"q1","component":"TextField","label":"1. -7 的相反数是______","value":{"@path":"/answers/q1"},"placeholder":"在此作答"},{"id":"q2","component":"ChoicePicker","label":"2. -3 的相反数是（　）","variant":"mutuallyExclusive","displayStyle":"chips","options":[{"label":"A. 3","value":"A"},{"label":"B. -3","value":"B"}],"value":{"@path":"/answers/q2"}},{"id":"submit","component":"Button","variant":"primary","child":"submitText","action":{"event":{"name":"submit_exam","context":{"操作":"提交答案","第1题":{"@path":"/answers/q1"},"第2题":{"@path":"/answers/q2"}}}}},{"id":"submitText","component":"Text","text":"提交"}]}}
\`\`\`
要求：
1. 表格类内容必须使用 Table 组件，不要输出 Markdown 表格或 HTML。
2. 每个代码块只输出一个完整 JSON 消息，JSON 必须可解析，字符串内不要出现未转义换行。
3. 普通讲解文字照常写在围栏外，表格只放结构化数据。
4. 当收到以「[A2UI 界面操作]」开头的消息时，按其中 JSON 的 action.name 与 action.context 理解用户刚才在界面上的操作，结合当前对话继续回复；需要更新已有界面时输出新的 A2UI 消息（使用同一 surfaceId 的 updateComponents/updateDataModel 或重新 createSurface）。
5. 试卷/练习题不要提前把答案写在卷面上，等用户提交后（收到 submit_exam 类动作）再逐题判对错、给得分与简短解析。
`

// 普通对话的系统提示词：行为规则来自 lecture/rules/conversation.md；多轮上下文由 Pi 会话自己维护，不再拼历史消息
export function chatSystemPrompt(): string {
  const rule = lectureRule('conversation')
  return rule ? `${rule}\n${A2UI_PROTOCOL}` : A2UI_PROTOCOL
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
    {
      role: 'system',
      content: profileBlock(profile) + '\n' + OUTLINE_SCHEMA_DESCRIPTION,
    },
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
        profileBlock(profile) +
        `\n\n【本次任务】只生成「${MODULE_LABEL[kind]}」模块的卡片。\n` +
        MODULE_SCHEMA[kind],
    },
    {
      role: 'user',
      content: `章节：${chapter}\n\n已确定的课程目录（不得改动，后续模块会按它继续生成）：\n${outlineText}\n\n本次生成「${MODULE_LABEL[kind]}」模块，共 ${items.length} 张卡片，必须与以下目录条目按顺序一一对应：\n${itemLines}\n\n只输出一个 JSON 数组（包含 ${items.length} 张 ${kind} 卡片），不要任何解释文字或代码块标记。`,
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
        '只输出一张 INTERACTIVE_QUIZ 卡片的 JSON 对象（不要数组、不要代码块标记），字段按 quiz-authoring 技能里的卡片结构；title 用“变式训练”，block_id 用 v1，voice_script 固定为空数组 []。与原题同知识点、同类型，但换数字或换情境。',
    },
    {
      role: 'user',
      content: `章节：${chapter}\n原题（学生做错了）：\n${original}\n请生成 1 道同源变式题。`,
    },
  ]
}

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
        lectureRule('quiz-explain') +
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
        lectureRule('quiz-explain') +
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
        lectureRule('answer') +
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
        lectureRule('answer') +
        '\n学生说没听懂你刚才的回复。只输出一个 JSON 对象：{"text":"更通俗的重新讲解（口语化，150 字以内）","voice_script":""}。\n要求：1. 先给一句最直白的核心结论，再分两小步解释，用生活化例子或更具体的说法。\n2. 不要照抄原回复，不要复述学生的问题，不要开场白或结尾寒暄。\n3. 数学用 $...$ 标注。' +
        paceRule(pace),
    },
    {
      role: 'user',
      content: `章节：${chapter}\n当前会话已绑定产物的全部卡片内容（如有，按《产物名》分组）：\n${artifactContent || '（无）'}\n当前卡片内容（如有）：\n${contextText || '（无）'}\n你刚才的回复：\n${previousReply}`,
    },
  ]
}

export function buildFeynmanMessages(
  chapter: string,
  contextText: string,
  explanation: string
): { role: 'system' | 'user'; content: string }[] {
  return [
    {
      role: 'system',
      content:
        lectureRule('feynman') +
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
        lectureRule('answer') +
        '\n你正在给学生做局部答疑。只输出一个 JSON 对象：{"text":"展示并朗读的解答（口语化短句，可用 LaTeX）","voice_script":""}。\n要求：聚焦学生划选的片段，用更通俗的语言或生活例子拆解这一步逻辑，简短（120 字以内）。',
    },
    {
      role: 'user',
      content: `章节：${chapter}\n所在卡片内容：\n${contextText}\n学生划选并说没看懂的片段：\n${selectedText}`,
    },
  ]
}

// 已有课程自由输入的 JSON 输出协议（行为规则在 lecture/rules/user-input.md）
const USER_INPUT_PROTOCOL = `只输出一个 JSON 对象，不要任何解释或代码块标记：
{"reply":"展示给学生的回答（口语化短句，150 字以内，数学用 $...$；若按技能出了题，这里写一句简短确认语）","questions":[]}
规则：需要出题时，questions 为按 quiz-authoring 技能创建的 INTERACTIVE_QUIZ 卡片数组（字段结构见技能）；不需要出题时 questions 固定为空数组 []。`

export function buildUserInputMessages(
  chapter: string,
  contextText: string,
  question: string,
  artifactContent = ''
): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: withProtocol(lectureRule('user-input'), USER_INPUT_PROTOCOL) },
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
        lectureRule('answer') +
        '\n你在回答学生关于当前课程的提问。只输出一个 JSON 对象：{"text":"展示并朗读的解答（口语化短句，可用 LaTeX）","voice_script":""}。\n要求：\n1. 结合当前卡片上下文，直接回答问题本身，通俗简短（150 字以内）。\n2. 只接受与当前学科学习、学习方法、或学生身心安全（情绪、压力、校园安全、人际困扰等）相关的对话。\n3. 对与学习无关的闲聊、娱乐八卦、游戏、敏感或不当话题，一律礼貌拒绝，并用一句话把话题引导回学习（例如：我们先把注意力放回这道题吧）。\n4. 若学生表达出明显的情绪困扰或身心安全问题，先给予温和的关心和正确引导（必要时建议告诉家长或老师），再询问是否继续学习。',
    },
    {
      role: 'user',
      content: `章节：${chapter}\n当前卡片内容：\n${contextText}\n学生的问题：\n${question}`,
    },
  ]
}
