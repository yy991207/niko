import type { ToolDefinition } from '@earendil-works/pi-coding-agent'

// A2UI 工具：模型通过调用该工具输出声明式界面消息，前端按现有 A2UI 渲染器展示
// 工具描述即提示词协议，Pi 会自动把描述注入系统提示；A2UI 开关关闭时不注册该工具
const A2UI_DESCRIPTION = `渲染 A2UI 声明式界面。根据展示内容的需要决定选择 Markdown 格式或 A2UI 格式：普通讲解与文字内容直接以 Markdown 写在回复正文里；需要结构化卡片、表格、清单或可交互组件时调用本工具。

参数 messages 是 A2UI 协议消息数组，每条是一个完整 JSON 对象（如 createSurface / updateComponents / updateDataModel）。表格示例：
{"version":"1.0","createSurface":{"surfaceId":"s1","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","components":[{"id":"root","component":"Column","children":["title","table"]},{"id":"title","component":"Text","text":"标题"},{"id":"table","component":"Table","caption":"可选标题","columns":["列1","列2"],"rows":[["值1","值2"],["值3","值4"]]}]}}

可用组件：Column、Row、Card、Text、List、Divider、Button、TextField、ChoicePicker、CheckBox 以及自定义 Table（columns 为列头字符串数组，rows 为字符串二维数组，caption 可选）。

要求：
1. 每条消息必须是可解析的完整 JSON 对象，字符串内不要出现未转义换行。
2. 当收到以「[A2UI 界面操作]」开头的消息时，按其中 JSON 的 action.name 与 action.context 理解用户刚才在界面上的操作，结合当前对话继续回复；需要更新已有界面时调用本工具输出同一 surfaceId 的 updateComponents/updateDataModel 或重新 createSurface。`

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
  promptSnippet: '根据展示内容需要选择 Markdown 或调用 A2UI 渲染结构化界面',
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
