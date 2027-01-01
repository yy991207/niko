import type { ToolDefinition } from '@earendil-works/pi-coding-agent'

// A2UI 工具：模型通过调用该工具输出声明式界面消息，前端按现有 A2UI 渲染器展示
// 工具描述即提示词协议，Pi 会自动把描述注入系统提示；A2UI 开关关闭时不注册该工具
const A2UI_DESCRIPTION = `渲染 A2UI 声明式界面。根据展示内容的需要决定选择 Markdown 格式或 A2UI 格式：同一份结构化内容二选一，不要既写 Markdown 又调用本工具；普通讲解、推导和文字内容直接以 Markdown 写在回复正文里；需要结构化表格、卡片清单或让用户填写/选择的交互表单时调用本工具。

参数 messages 是 A2UI v1.0 协议消息数组，每条是一个完整 JSON 对象，必须带 "version": "1.0"。调用时参数必须是 {"messages": [ ... ]}：messages 为 JSON 对象数组，不要把 messages 或其中任何一条消息序列化成 JSON 字符串。仅支持以下命令：
- createSurface：创建新界面，必须带唯一 surfaceId 与 catalogId（固定为 "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"），components 中须有 id 为 "root" 的根组件；可附带 dataModel 作为初始数据。
- updateComponents / updateDataModel：更新已存在的 surfaceId，同一轮中 createSurface 必须排在前面。
- deleteSurface：删除已存在的 surfaceId；需要复用同名 surfaceId 时，必须先删除。

可用组件（id 只用字母、数字、下划线，且不以数字开头；同一 surface 内唯一）：
- 布局：Column、Row（children 为子 id 数组，可用 justify/align/weight）、Card（child 为单个子 id）、List（direction 为 vertical/horizontal）、Divider（axis 为 horizontal/vertical）
- 内容：Text（text 支持简单 Markdown，variant 为 caption/body）、自定义 Table（caption 可选，columns 为字符串数组，rows 为字符串二维数组）
- 输入：TextField（label、value、placeholder、variant 为 shortText/longText/number/obscured）、CheckBox（label、value）、ChoicePicker（label、options 为 [{label, value}]、value 为选中值数组、variant 为 mutuallyExclusive/multipleSelection、displayStyle 为 checkbox/chips、filterable）、Button（child 指向一个 Text、variant 为 default/primary/borderless、action 为事件）
- 按需使用：Tabs（tabs 为 [{title, child}]）、Modal（trigger/content）、Slider（label、min、max、value、steps）、DateTimeInput（value 为 ISO 8601、enableDate/enableTime）、Icon、Image、Video、AudioPlayer。媒体组件只能使用真实可访问的 URL，不得编造链接；无明确需要时优先用 Text 与 Table。

示例 1，静态表格：
{"messages":[{"version":"1.0","createSurface":{"surfaceId":"s1","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","components":[{"id":"root","component":"Column","children":["title","table"]},{"id":"title","component":"Text","text":"标题"},{"id":"table","component":"Table","caption":"可选标题","columns":["列1","列2"],"rows":[["值1","值2"],["值3","值4"]]}]}}]}

示例 2，交互表单（用 dataModel 与 @path 绑定，提交时把用户输入带进 context）：
{"messages":[{"version":"1.0","createSurface":{"surfaceId":"quiz1","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","dataModel":{"answer":"","pick":[]},"components":[{"id":"root","component":"Column","children":["title","answer","pick","submit"]},{"id":"title","component":"Text","text":"请作答"},{"id":"answer","component":"TextField","label":"你的答案","value":{"@path":"/answer"}},{"id":"pick","component":"ChoicePicker","label":"选项","options":[{"label":"A","value":"A"},{"label":"B","value":"B"}],"value":{"@path":"/pick"}},{"id":"submit","component":"Button","variant":"primary","child":"submit_text","action":{"event":{"name":"submit_answer","context":{"answer":{"@path":"/answer"},"pick":{"@path":"/pick"}}}}},{"id":"submit_text","component":"Text","text":"提交答案"}]}}]}

示例 3，清空表单中的某个字段：
{"messages":[{"version":"1.0","updateDataModel":{"surfaceId":"quiz1","path":"/answer","value":""}}]}

交互闭环：用户点击 Button 或操作输入组件后，前端会把 action.event.name 与解析后的 context 以「[A2UI 界面操作]」开头的隐藏用户消息回传给你。请按 name 判断用户意图，从 context 读取用户填写的值继续回复；不要重新 createSurface 同一个 surfaceId，如需改界面请用 updateComponents 或 updateDataModel。若需要把用户可见的话术一起回传，可在 event 中设置 userMessage。

要求：
1. messages 中每条必须是可独立 JSON.parse 的完整 JSON 对象；字符串值内不得出现未转义换行或控制字符，长文本用 \\n 转义。
2. 围栏或工具输出内只放 JSON 消息，不写解释文字；普通说明写在回复正文里。
3. 不要输出 theme、@call、functionCall、sendDataModel 或上面未列出的组件，这些在当前渲染端不生效。
4. 调用本工具后，正文不要再以 Markdown 表格或清单重复输出同一份表格/卡片内容；正文只写简短说明或结论，结构化内容只由本工具呈现一次。`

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

function parseMessageItem(item: unknown): unknown {
  if (typeof item !== 'string') return item
  try {
    return JSON.parse(item)
  } catch {
    return item
  }
}

// Pi 在参数校验前调用，兼容模型把 messages 或其元素序列化成 JSON 字符串的情况
function prepareA2uiArguments(args: unknown): A2uiToolParams {
  if (!args || typeof args !== 'object') return args as A2uiToolParams
  const raw = args as Record<string, unknown>
  const { messages } = raw
  if (typeof messages === 'string') {
    try {
      const parsed: unknown = JSON.parse(messages)
      if (Array.isArray(parsed)) {
        return { ...raw, messages: parsed.map(parseMessageItem) } as unknown as A2uiToolParams
      }
    } catch {
      // 解析失败保持原值，交由参数校验报错
    }
  } else if (Array.isArray(messages)) {
    return { ...raw, messages: messages.map(parseMessageItem) } as unknown as A2uiToolParams
  }
  return raw as unknown as A2uiToolParams
}

// 直接用普通对象定义工具（defineTool 只是类型辅助），避免主进程 CJS 包静态加载 ESM 版 Pi SDK
export const a2uiTool = {
  name: 'a2ui',
  label: 'A2UI 界面',
  description: A2UI_DESCRIPTION,
  promptSnippet: '根据展示内容需要选择 Markdown 或调用 A2UI 渲染表格、卡片与交互表单',
  parameters,
  prepareArguments: prepareA2uiArguments,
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
