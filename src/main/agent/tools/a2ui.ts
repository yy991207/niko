import type { ToolDefinition } from '@earendil-works/pi-coding-agent'

// A2UI 工具：模型通过调用该工具输出声明式界面消息，前端按现有 A2UI 渲染器展示
// 工具描述即提示词协议，Pi 会自动把描述注入系统提示；A2UI 开关关闭时不注册该工具
const A2UI_DESCRIPTION = `渲染 A2UI 声明式界面。当回复需要展示表格、对比、清单卡片等结构化内容，或需要用户作答（试卷/练习/填空）时调用本工具，普通讲解文字仍写在正文里。

参数 messages 是 A2UI 协议消息数组，每条是一个完整 JSON 对象（如 createSurface / updateComponents / updateDataModel）。表格示例：
{"version":"1.0","createSurface":{"surfaceId":"s1","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","components":[{"id":"root","component":"Column","children":["title","table"]},{"id":"title","component":"Text","text":"标题"},{"id":"table","component":"Table","caption":"可选标题","columns":["列1","列2"],"rows":[["值1","值2"],["值3","值4"]]}]}}

可用组件：Column、Row、Card、Text、List、Divider、Button、TextField、ChoicePicker、CheckBox 以及自定义 Table（columns 为列头字符串数组，rows 为字符串二维数组，caption 可选）。
交互表单（用户可作答 + 提交）：
- 答案存在 dataModel 里（在 createSurface 里写 "dataModel":{"answers":{...}}），输入组件用 {"@path":"/answers/q1"} 绑定，用户填写/选择会自动写回。
- 选择题用 ChoicePicker（"variant":"mutuallyExclusive"、"displayStyle":"chips"，options 每项 {label,value}，value 绑定到初始值为 [] 的路径）；填空/解答用 TextField（长解答加 "variant":"longText"）；题干用 Text 或 Table。
- 提交按钮用 Button（"variant":"primary"，child 指向一个 Text 组件），action 写事件：{"event":{"name":"submit_exam","context":{"操作":"提交《××》试卷答案","第1题":{"@path":"/answers/q1"},...}}}，context 的键写成用户能看懂的中文标签，值用 @path 绑定答案。
交互表单示例：
{"version":"1.0","createSurface":{"surfaceId":"form1","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","dataModel":{"answers":{"q1":"","q2":[]}},"components":[{"id":"root","component":"Column","children":["q1","q2","submit"]},{"id":"q1","component":"TextField","label":"1. -7 的相反数是______","value":{"@path":"/answers/q1"},"placeholder":"在此作答"},{"id":"q2","component":"ChoicePicker","label":"2. -3 的相反数是（　）","variant":"mutuallyExclusive","displayStyle":"chips","options":[{"label":"A. 3","value":"A"},{"label":"B. -3","value":"B"}],"value":{"@path":"/answers/q2"}},{"id":"submit","component":"Button","variant":"primary","child":"submitText","action":{"event":{"name":"submit_exam","context":{"操作":"提交答案","第1题":{"@path":"/answers/q1"},"第2题":{"@path":"/answers/q2"}}}}},{"id":"submitText","component":"Text","text":"提交"}]}}

要求：
1. 表格类内容必须使用 Table 组件，不要输出 Markdown 表格或 HTML。
2. 每条消息必须是可解析的完整 JSON 对象，字符串内不要出现未转义换行。
3. 当收到以「[A2UI 界面操作]」开头的消息时，按其中 JSON 的 action.name 与 action.context 理解用户刚才在界面上的操作，结合当前对话继续回复；需要更新已有界面时调用本工具输出同一 surfaceId 的 updateComponents/updateDataModel 或重新 createSurface。
4. 试卷/练习题不要提前把答案写在卷面上，等用户提交后（收到 submit_exam 类动作）再逐题判对错、给得分与简短解析。`

interface A2uiToolParams {
  messages: Record<string, unknown>[]
}

// 参数 schema 用标准 JSON Schema，交由 Pi 做工具调用参数校验
const parameters = {
  type: 'object',
  properties: {
    messages: {
      type: 'array',
      description: 'A2UI 协议消息数组，每条为完整的 createSurface / updateComponents / updateDataModel 等消息对象',
      items: { type: 'object' },
    },
  },
  required: ['messages'],
} as never

// 直接用普通对象定义工具（defineTool 只是类型辅助），避免主进程 CJS 包静态加载 ESM 版 Pi SDK
export const a2uiTool = {
  name: 'a2ui',
  label: 'A2UI 界面',
  description: A2UI_DESCRIPTION,
  promptSnippet: '用 A2UI 工具渲染表格、卡片或可交互表单（试卷/练习/填空）',
  parameters,
  async execute(_toolCallId: string, params: unknown) {
    const { messages } = params as A2uiToolParams
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new Error('messages 必须是非空数组')
    }
    return {
      content: [{ type: 'text' as const, text: `已渲染 A2UI 界面（${messages.length} 条消息）` }],
      details: { messages },
    }
  },
} satisfies ToolDefinition
