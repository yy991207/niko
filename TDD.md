# 技术架构与设计文档（TDD）：AI-Tutor V1.0

> 版本：v1.3（2026-12-26）。本文档第 1~10 节与当前代码实现一致；第 11 节为仍有效的优化设计与待确认项。
> 标记说明：`[已实现]` 与代码一致；`[待实现]` 设计已定、代码未做；`[待确认]` 待产品拍板；`[已移除]` 已删除的历史设计。
> 配套产品文档：`PRD.md`。

---

## 1. 架构总览与技术选型

### 1.1 设计原则 `[已实现]`
* **单进程桌面交付**：Electron 打包为独立桌面应用，用户无需安装 Node.js 或数据库。
* **本地优先**：SQLite 存业务数据，本地目录存音频临时缓存与日志；密钥用系统级加密存储；仅访问用户配置的大模型接口、在线 TTS 与启用的联网类插件。
* **共享契约**：`shared/schemas` 用 Zod 统一约束 IPC 载荷、Agent WebSocket 协议、设置与 DTO。
* **主对话单一入口**：所有对话都走 Agent WebSocket 的 `conversation:send`；课程生成、答题、技能等并行链路已移除。

### 1.2 技术栈清单 `[已实现]`

| 层级 | 实际选型 | 说明 |
| :--- | :--- | :--- |
| 桌面容器 | Electron 45 + electron-vite 6 | 主进程 / 预加载 / 渲染进程一体化构建；开发态开放 CDP 端口 9222 |
| 前端 | React 19 + TypeScript 7 + Tailwind CSS 3 | 统一浅色主题（浅灰侧栏 + 纯白内容区 + 细边框 + 小圆角）；控件基于 shadcn/ui 风格基础组件（Radix）；对话页按 AI Elements 模式组合（`components/ui` 下 message / bubble / message-scroller / trace / input-group / attachment，滚动容器用 `@shadcn/react/message-scroller`） |
| 状态管理 | Zustand 5 | `useLessonStore`（对话状态）、`useSettingsStore`（设置与登录状态）；界面偏好（侧栏收起、分栏宽度）存 localStorage |
| 公式与文本 | `shared/utils/text.ts`（自研） | 不使用 KaTeX；`stripLatexForDisplay` 转可读纯文本，`textToSpeech` 转朗读口语文本 |
| Markdown | `marked` 18 | 对话消息与 md 产物渲染 |
| 主进程运行时 | Node.js + TypeScript | 对话调度、数据存储、IPC、WS 服务 |
| 大模型调用 | Pi Agent SDK（`@earendil-works/pi-coding-agent` 1.10） | 按会话常驻的 `AgentSession`（`chatSession.ts`），注册自定义 provider `ai-tutor`（`openai-completions`）；资源加载器不加载技能与系统提示词，仅注入数据库中的 `AGENTS.md`；一次性调用 `completeText` 用于连通性测试 |
| Agent 通信 | WebSocket（`ws`） | 主进程起本地 Agent WS 服务（`ws://127.0.0.1:17321`，环境变量 `AI_TUTOR_WS_PORT` 可覆盖）；页面通过 `renderer/src/agent/agentSocket.ts` 请求/订阅；支持流式正文、思考过程推送、打断；二进制帧与 `voice:*` 消息预留语音输入 |
| 扩展包 | `pi-subagents`、`pi-web-access`、`pi-mcp-adapter` | 在设置页「插件配置」逐项开关；MCP 配置经 `pi-mcp-adapter` 暴露工具 |
| 本地存储 | SQLite（`better-sqlite3` 13）+ Drizzle ORM 0.45 | 11 张表（含旧表旧列兼容保留），建表语句 + 幂等补列 + 旧数据迁移 |
| 在线 TTS | `node-edge-tts` | 4 个中文在线音色，输出 mp3；429 退避重试；仅用于主对话消息朗读与设置页试听 |
| 本地 TTS | Windows PowerShell + System.Speech | 音色 `huihui-local`（Microsoft Huihui Desktop），输出 wav，离线可用，非 Windows 不可用 |
| 共享校验 | Zod 4 | IPC 入参、WS 协议、设置、DTO、trace 快照 |
| 未使用 / 待清理 | `shared/utils/jsonScan.ts` | 历史流式卡片解析器，已无引用，待清理（不得再作为技术选型引用） |

### 1.3 目录结构映射 `[已实现]`

```text
shared/
  schemas/
    agent.schema.ts      # Agent WS 协议：事件、客户端消息、trace、ConversationReply
    event.schema.ts      # 仅 ChatImage（对话图片附件）
    ipc.ts               # IPC 通道名、入参校验、DTO、LessonErrorCode、AudioReadyPayload
    settings.schema.ts   # 设置、模型、MCP、插件、工具、Agent 设置、TTS 音色
  types/index.ts         # 共享类型
  utils/text.ts          # 公式与朗读文本处理
  utils/jsonScan.ts      # 未使用（待清理）
src/main/
  index.ts               # 应用启动、单实例锁、WS 与 IPC 初始化
  windows.ts             # 主窗口与独立会话窗口创建、去重聚焦、主窗口关闭时级联关闭
  logger.ts              # 异步日志、脱敏、5MB 滚动
  agent/
    wsServer.ts          # Agent WS 服务：鉴权、路由、广播、请求中止
    chatSession.ts       # Pi 常驻会话、promptChatSession、超时/打断、截断
    client.ts            # Pi 模型/provider、资源加载器、设置管理器、completeText、LessonError
    piSessionTruncate.ts # Pi JSONL 截断
    plugins.ts           # 启用插件的扩展入口解析
    sender.ts            # 未使用（待清理）
    tools/saveArtifact.ts # save_artifact 工具
    tools/a2ui.ts        # a2ui 工具
  database/
    schema.ts            # Drizzle 表定义（含兼容旧表旧列）
    index.ts             # 建表 SQL、幂等补列、旧数据迁移
  ipc/index.ts           # 37 个 invoke 通道注册、登录校验包装
  services/
    auth.ts              # 账户、密码哈希、wsToken、数据归属迁移
    conversation.ts      # chatReply：加载模型配置并调用 Pi 会话
    library.ts           # 会话、消息、产物、截断、落库
    llm.ts               # testConnection 连通性测试
    localSpeech.ts       # Windows 本地语音合成
    mcp.ts               # MCP 配置 CRUD、导入、测试、同步 Pi
    models.ts            # 模型配置 CRUD、选择、loadChatConfig / loadChatConfigForSession
    piSessions.ts        # pi_sessions 表读写
    sessionActivity.ts   # 生成中标记（旧）与待处理对话计数
    settings.ts          # 设置读写、工具/插件/Agent 设置、安全存储加解密
    speech.ts            # 语音合成统一入口、试听
    trace.ts             # TraceRecorder 思考过程采集
    ttsLimiter.ts        # TTS 并发限流
src/preload/
  index.ts               # contextBridge 暴露 window.tutorApi、agentWsUrl、错误转发
  global.d.ts            # window.tutorApi 类型声明
src/renderer/src/
  App.tsx                # 登录态、视图切换（study / library）、设置弹窗、WS 事件注册
  main.tsx               # 渲染入口
  index.css              # 主题变量与全局样式
  agent/agentSocket.ts   # Agent WS 客户端
  audio/audioQueue.ts    # 主对话语音播放队列（playChatReply / stopChatReply）
  pages/
    StudyPage.tsx        # 同步学习页（对话流）
    LibraryPage.tsx      # 资料库入口（包装 ArtifactsPage）
    ArtifactsPage.tsx    # 产物列表与预览
  stores/
    useLessonStore.ts    # 对话、消息、思考过程、语音播放状态
    useSettingsStore.ts  # 设置与登录状态
  components/
    LoginPage.tsx        # 登录页
    Markdown.tsx         # Markdown 渲染
    a2ui/                # A2UI 卡片渲染（A2uiBlock / catalog）
    ai-elements/artifact.tsx # 附件样式基础件
    artifacts/           # ArtifactCard / ArtifactViewer / MarkdownDocument
    chat/                # ChatComposer / ChatMessage / ChatTrace / ChatModelMenu / ChatAutoScroll / StatusBanner / ComposerAttachment / UserMessageToc / Suggestion（未使用）
    common/              # ActionButton / ConfirmDialog / EmptyState / ListItem / PanelHeader / SurfaceCard
    layout/              # AppSidebar / Mascot（未使用）
    settings/            # SettingsModal / ModelPanel / AgentPanel / ToolsPanel / PluginsPanel / McpPanel
    ui/                  # shadcn 风格基础组件
  utils/                 # a2ui / audio / chatAttachments / chatTraceOpenState / time
  lib/                   # utils / scrollbar
```

已删除目录与文件（不再存在于仓库）：根目录 `diagnostic-assessment/`、`lecture/`、`quiz-authoring/`、`textbook-tutor-and-quiz/`、`skills-lock.json`；`shared/schemas/lesson.schema.ts`、`shared/schemas/progress.schema.ts`；`src/main/services/{skills,teaching,lesson,lessonState,lessonJson,courseAudio,audioPrebuild,speechScript,sessionProgress}.ts`、`src/main/agent/blockScanner.ts`、`src/main/teaching/prompt.ts`；`src/renderer/src/components/textbook/`、`components/settings/SkillsPanel.tsx`、`components/tracker/SelectionPopover.tsx`、`pages/MistakeBookPage.tsx`。

### 1.4 窗口与进程安全 `[已实现]`
* 单实例锁；窗口 1280×860，最小 1024×720；`titleBarStyle: 'hidden'` + `titleBarOverlay` 高度 46。
* `contextIsolation: true`、`nodeIntegration: false`、`sandbox: false`；渲染进程只通过 `window.tutorApi` 调用主进程。
* 开发模式附加 `remote-debugging-port=9222`。
* 退出前停止 WS 服务、销毁全部 Pi 会话、关闭数据库。

---

## 2. 模块职责与边界 `[已实现]`

| 模块 | 职责 | 边界 / 说明 |
| :--- | :--- | :--- |
| `main/index.ts` | 启动顺序：日志 → 数据库 → 默认模型迁移 → 默认账户 → IPC → WS → 窗口 | 不承载业务逻辑 |
| `main/agent/wsServer.ts` | WS 鉴权、消息路由、`conversation:send` 落库与广播、打断、状态查询 | 不直接调模型，经 `conversation.ts` |
| `main/services/conversation.ts` | `chatReply`：加载会话模型配置 → 调 `promptChatSession` → 返回去空白正文 | 只服务普通对话 |
| `main/agent/chatSession.ts` | Pi 常驻会话管理、流式回调、A2UI 代码块拼接、超时与强制收尾、错误映射、截断与销毁 | 不含会话消息落库（由 `wsServer` 调 `library.ts`） |
| `main/agent/client.ts` | `LessonError`（含 `partialText`）、provider 注册、资源加载器、设置管理器、`completeText`、`mapModelError` | 不读写业务表 |
| `main/services/models.ts` | 模型配置 CRUD、全局/会话选择、`loadChatConfig` / `loadChatConfigForSession`、旧单模型配置迁移 | 加密/解密委托 `settings.ts` |
| `main/services/library.ts` | 会话、消息、产物、绑定关系、编辑截断、按账户过滤、DTO 转换 | 所有会话/产物数据访问入口 |
| `main/services/trace.ts` | 思考过程采集与节流推送，生成快照 | 不直接落库 |
| `main/services/speech.ts` + `localSpeech.ts` + `ttsLimiter.ts` | 语音合成、试听、限流与重试 | 不管理播放队列 |
| `main/services/settings.ts` | `app_settings` 读写、工具/插件/Agent 设置、`encryptKey` / `decryptKey` | 不含模型与 MCP 业务 |
| `main/services/mcp.ts` | MCP 配置 CRUD、导入、测试、同步到 Pi 适配器 | 配置整体加密 |
| `main/services/auth.ts` | 账户、登录、wsToken、默认账户与历史数据归属 | 不处理 IPC 通道 |
| `main/services/localOpenWays.ts` | 本地文件打开方式：macOS 用 `osascript`（JXA `NSWorkspace`）枚举可打开文件的应用、过滤标准应用目录并去重、取应用图标；`open -a` 指定应用打开 | 仅 macOS 枚举，其它平台返回空列表 |
| `main/agent/tools/*` | `save_artifact` 与 `a2ui` 工具定义 | `save_artifact` 调 `library.createDocumentArtifact` |
| `main/ipc/index.ts` | 37 个 invoke 通道注册、`requireAccountId` 包装、客户端错误日志转发 | 对话与流式推送不走 IPC |
| `main/windows.ts` | 主窗口与独立会话窗口创建（共用外观参数）、`sessionId → 窗口` 去重聚焦、主窗口关闭时级联关闭独立窗口 | 独立窗口通过 URL query `window=session&session=<id>` 指定会话 |
| `renderer/src/agent/agentSocket.ts` | WS 连接、令牌配置、请求/响应配对、事件订阅、自动重连 | 不存业务状态 |
| `renderer/src/stores/useLessonStore.ts` | 会话/消息/思考过程/语音状态，WS 事件处理，发送、停止、编辑重发、朗读 | 以数据库回拉结果为准 |
| `renderer/src/pages/StudyPage.tsx` | 对话页布局、输入与附件、消息过滤与产物卡片锚定、编辑确认 | 无右侧产物面板 |
| `renderer/src/pages/ArtifactsPage.tsx` | 产物列表、预览、重命名、删除、批量操作、前往源对话 | 只读预览 |
| `renderer/src/components/settings/*` | 设置弹窗与各配置面板 | 无 Skill 面板 |
| `renderer/src/audio/audioQueue.ts` | 主对话语音独占播放与抢占 | 无课程队列、无倍速 |

---

## 3. 核心业务数据流

### 3.1 主对话链路 `[已实现]`
```text
StudyPage.handleSend
  → useLessonStore.sendConversation(message, hidden, images, editTargetMessageId)
  → agentSocket.request('conversation:send', payload, targetSessionId)
  → wsServer.routeMessage → conversationSend
      → 解析 ConversationSendPayloadSchema
      → 新建 AbortController 并登记到 activeControllers
      → 有 edit_target_message_id：truncateChatHistoryFromMessage(sessionId, id)
      → sid = sessionId ?? createChatSession(hidden ? '界面操作' : message)
      → 非隐藏时 appendChatMessage(sid, 'user', message) 得到 userMessageId
         （新会话时 incPendingConversation(sid) 并 broadcastSessionCreated(sid)）
      → trace = createTrace(sid)；trace.step('组织回复内容')
      → chatReply(sid, message, signal, onThinking, trace, images)
          → loadChatConfigForSession(sid)
          → promptChatSession(sid, message, config, { signal, onThinking, trace, images })
              → ensureChatSession（签名变化则重建）
              → session.prompt(message, { expandPromptTemplates: false, images })
              → message_update：text_delta 累加正文；thinking_delta 调 onThinking
              → tool_execution_* / subagent / source / error 写入 trace
              → 结束：composeFinalText()（正文 + 末尾 a2ui 代码块）
      → appendChatMessage(sid, 'assistant', replyText, null, 'text', trace.snapshot())
      → trace.finish()
      → 返回 { intent: 'CHAT', sessionId, reply, user_message_id, assistant_message_id }
      → broadcastSessionUpdated(sid)
  → 前端收到 response：记住会话、替换乐观消息 id、迁移思考过程展开状态、追加助手消息
  → 前端收到 session:updated：listSessionMessages 回拉并覆盖消息列表
```

* 新会话标题取消息前 60 字；`hidden: true` 且已有会话时不落库用户消息，也不追加用户气泡。
* `pendingConversations` 在请求开始递增、`finally` 递减；`session:state` 返回 `{ session_id, streaming, pendingConversations }`。
* 所有 WS 客户端断开后 10 秒宽限（`DISCONNECT_GRACE_MS`）才 abort 全部请求。

### 3.2 思考过程落库时序 `[已实现]`
```text
TraceRecorder（trace.ts）
  step / thinking / progress / toolStart / toolUpdate / toolEnd
  subagentStart / subagentUpdate / subagentEnd / source / error
  → onEmit(snapshot, running) 节流推送（thinking 120ms，其它立即）
  → wsServer 广播 { type: 'chat:trace', session_id, payload: { session_id, items, duration_ms, running } }
  → 前端 onChatTrace（仅当前会话）更新 chatTrace

正常结束：
  wsServer → appendChatMessage(..., trace.snapshot()) → trace.finish() → response → session:updated

停止 / 报错 / 超时 / 强制打断：
  chatSession.promptChatSession catch
    → mapTurnError(err, abortedByUser, timedOut)
    → mapped.partialText ||= composeFinalText()   // 部分正文（含 a2ui 代码块）
    → throw mapped
  wsServer.conversationSend catch
    → partialText = err instanceof LessonError ? err.partialText : ''
    → snapshot = trace ? trace.finish() : { items: [], duration_ms: 0 }
    → messageId = appendChatMessage(sid, 'assistant', partialText, null, 'text', snapshot)
    → messageId 非空：assistantSaved = true，broadcastSessionUpdated(sid)
    → 重新抛出 err → 外层 fail 返回 response { ok: false, error: { code, message } }
  finally：trace?.finish()；decPendingConversation；untrack

前端：
  onSessionUpdated（payload.session_id === 当前会话）
    → listSessionMessages(sid) → 覆盖 messages，清空 chatThinking / chatTrace
    → loadSessions()、refreshSessionArtifacts()
  sendConversation catch
    → 清空 chatThinking / chatTrace
    → conversationStopped 为 true 时静默，否则设置 error
    → 再兜底回拉一次 listSessionMessages
```

* `TraceRecorder` 的 `step` 与 `error` 对相邻重复去重；`progress` 同名原地更新；`source` 按 URL 去重；单字段截断到 4000 字；`finish()` 补发 `running: false` 快照并返回，重复调用只返回不再推送。
* `appendChatMessage` 规则：正文 trim 后为空且 trace items 为空时跳过并返回空串；只要 trace 有 items 就落库（正文可为空）；`trace_json` 仅在 items 非空时写入，`trace_ms` 取快照耗时。
* 前端停止流程：`stopConversation` 仅在 `chatThinking` 时置 `conversationStopped = true` 并发送 `interrupt`；`interrupt` 立即返回 `{ interrupted: count }`，落库与广播由 `conversationSend` 的 catch 异步完成。

### 3.3 产物 `save_artifact` 与 `a2ui` `[已实现]`
* **`save_artifact`**（`agent/tools/saveArtifact.ts`）：参数 `name`（非空，截断 100 字）、`format`（`md` / `html`）、`content`（非空，上限 200000 字）；执行 `createDocumentArtifact`：
  1. 校验会话归属；写入 `artifacts`（`kind = 'document'`、`format`、`path = artifacts/<id>/<安全文件名>.<format>`、`content`、`blocks_json = '[]'`、`narration_json = '[]'`）。
  2. 幂等写入 `session_artifacts` 绑定。
  3. `appendChatMessage(sessionId, 'assistant', title, artifactId, 'artifact', null, path)`。
  4. 返回文本与 `details` 给模型。
* **`a2ui`**（`agent/tools/a2ui.ts`）：参数 `messages` 非空数组；工具成功时 `chatSession` 把每条消息 `JSON.stringify` 推入 `turn.a2uiBlocks`，`composeFinalText()` 在正文末尾追加 ```` ```a2ui ```` 代码块；前端 `A2uiBlock` 解析渲染，动作通过 `formatA2uiActionMessage` 转成文本，以 `hidden: true` 发回。
* **前端锚定**：`StudyPage` 过滤 `kind = 'artifact'` 的消息，按会话产物顺序把 `ArtifactCard` 锚定在本轮最后一条可见 AI 回复之后；点击卡片 `onOpenLibrary` 跳转资料库。
* **删除规则**：删除会话只解除绑定并把 `artifacts.session_id` 置空（资料库显示「源对话已删除」）；删除产物清理 `session_artifacts` 并清空会话默认 `artifact_id` / `artifact_path`。

### 3.4 主对话语音朗读 `[已实现]`
```text
ChatMessage 朗读按钮
  → useLessonStore.speakChatMessage(messageId, text)
      → 同一消息正在播放/合成：stopChatSpeech()
      → spoken = textToSpeech(text).trim()
      → window.tutorApi.speak(spoken, null)        // IPC speech:speak，source = 'temp'
          → speech.synthesizeSpeech(spoken, ttsVoice, speechRate, null, null, 'temp')
              → huihui-local：runWithTtsLimit('temp', synthesizeLocalSpeech)  // PowerShell System.Speech，wav
              → 在线音色：runWithTtsLimit('temp', EdgeTTS 合成，最多 3 次，429 退避 1s/2s，超时 20s，mp3)
      → audioQueue.playChatReply(messageId, audio, { onStart, onEnd })
          → 停止旧音频，base64 转 Blob URL 播放，结束后清理
      → 失败：error「语音暂时没合成出来，不影响看文字，点「重试语音」再试一次」，errorCode = 'TTS_FAILED'
```

* 合成请求带令牌 `chatSpeechToken`，过期结果直接丢弃；切换会话、新建会话、发送新消息时停止播放。
* `ttsLimiter`：全局上限 4、单通道上限 2；通道枚举仍为 `course` / `temp`，当前只用 `temp`。
* 设置页试听走 `speech:test`（固定文本，直接返回音频由前端播放）。

---

## 4. 共享数据契约（`shared/schemas`） `[已实现]`

### 4.1 `agent.schema.ts`
* 常量：`AGENT_WS_DEFAULT_PORT = 17321`、`AGENT_WS_PROTOCOL = 1`。
* `AgentServerEvent`：`hello`、`response`、`session:updated`、`session:created`、`chat:trace`（共 5 个）。
* `AgentClientMessage`：`conversation:send`、`session:state`、`interrupt`、`ping`（共 4 条）。
* 信封与应答：`AgentEnvelopeSchema { type, id?, session_id?, payload? }`；`AgentResponseSchema { type: 'response', id: string | null, ok: boolean, result?, error?: { code, message } }`。
* `ConversationSendPayloadSchema`：`session_id?`、`message`（trim 后至少 1 字）、`hidden?`、`images?: ChatImage[]`（最多 5）、`edit_target_message_id?`。
* `ConversationReplySchema`：`{ intent: 'CHAT', sessionId, reply, user_message_id?, assistant_message_id? }`（仅 `CHAT`）。
* `SessionStateSchema`：`{ session_id, streaming, pendingConversations }`。
* `AgentTextDeltaPayloadSchema`：`{ delta, scope: 'chat' }`。
* `ChatTracePayloadSchema`：`{ session_id, items, duration_ms, running }`。
* `TraceItemSchema`（按 `kind` 区分的联合类型，无 skill 类型）：
  * `step { text }`、`thinking { text }`、`progress { text, current, total }`
  * `tool { id, name, args?, status, output?, error?, durationMs? }`，`status` 为 `running` / `success` / `error`
  * `subagent { id, agent?, task?, model?, runId?, status, durationMs?, tools?: { name, status, output? }[], output?, error? }`
  * `source { title?, url }`、`error { message, detail? }`
* 预留：`AgentVoiceMessage`（`voice:start` / `voice:end`）与二进制语音帧。

### 4.2 `event.schema.ts`
* 仅 `ChatImageSchema { mimeType (1~64), data (1~8,000,000) }`；图片以 base64 内联随模型请求发送，不保存文件、不落库。

### 4.3 `settings.schema.ts`
* TTS：`LOCAL_TTS_VOICE = 'huihui-local'`；`TTS_VOICES` 5 项（`zh-CN-XiaoxiaoNeural` 晓晓、`zh-CN-XiaoyiNeural` 晓伊、`zh-CN-YunxiNeural` 云希、`zh-CN-YunyangNeural` 云扬、`huihui-local` 惠惠）；`DEFAULT_TTS_VOICE = 'zh-CN-XiaoxiaoNeural'`。
* `AppSettingsDTO`：`{ speechRate (0.8~1.5), autoPlayAudio, ttsVoice }`（已无 skill 配置；`autoPlayAudio` 保留但前端未用于自动播放）。
* 模型：`ModelDTO { id, name, baseUrl, modelNames[], contextWindow, hasApiKey, apiKeyMasked, createdAt }`；`SaveModelInput`（名称 1~60、接口地址 1~500、模型名 1~20、上下文窗口 4096~4000000）；`MAX_MODEL_NAMES = 20`；`ModelListDTO { models, currentModelId, currentModelName }`；`SelectModelInput { sessionId?, modelId, modelName }`。
* 工具：`BUILTIN_TOOLS` 10 项（`read` / `write` / `edit` / `bash` / `powershell` / `grep` / `find` / `ls` / `a2ui` / `save_artifact`）；`ToolConfigDTO`、`SaveToolsInput { enabled[] }`。
* 插件：`PLUGIN_DEFINITIONS` 3 项（`subagents` / `web-access` / `mcp-adapter`）；`PluginConfigDTO`、`SavePluginsInput { enabled[] }`。
* Agent：`THINKING_LEVELS` 7 档（`off` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max`）；`AgentSettingsDTO { agentsMd, thinkingLevel, compactionEnabled, retryEnabled, compactionThreshold }`（阈值 10~95，默认 80；`agentsMd` 上限 50000）。
* MCP：`McpServerConfigDTO`（`transport: 'stdio' | 'http'`、`command` / `args` / `env` / `url` / `headers`、`enabled`、`createdAt`）；`McpServerNameSchema`（1~40，仅字母数字下划线连字符）；`McpTestResult { ok, message, tools[] }`；`McpImportInput { json }`、`McpImportResult { imported[], errors[] }`。

### 4.4 `ipc.ts`
* `IpcInvoke`：37 个 invoke 通道（见 6.1）。
* `AudioReadyPayloadSchema`：`{ audio_id, block_id: string | null, section?: string | null, mime_type: 'audio/mpeg' | 'audio/wav', data_base64, rate (0.8~1.5), source: 'course' | 'temp'（默认 'course'）, index?, pause_ms?, checkpoint? }`（`course` 分支与 `index` / `pause_ms` / `checkpoint` 为历史兼容字段，当前只传 `source: 'temp'`）。
* `LessonErrorCodeSchema`：`NOT_CONFIGURED`、`TTS_FAILED`、`INVALID_API_KEY`、`INSUFFICIENT_BALANCE`、`TIMEOUT`、`NETWORK_ERROR`、`MODEL_ERROR`、`PARSE_ERROR`、`INTERRUPTED`、`UNKNOWN`。
* DTO：
  * `ChatMessageDTO { id, session_id, role: 'user' | 'assistant', kind: 'text' | 'artifact', content, artifact_id: string | null, artifact_path?, created_at, trace?: TraceItem[], trace_ms? }`。
  * `LearningSessionDTO { id, subject, chapter, status: 'IN_PROGRESS' | 'MASTERED', artifact_id, created_at, updated_at, accuracy: number | null, modelId }`（`accuracy` 固定为 `null`，`subject` 为空串，`status` 固定 `IN_PROGRESS`）。
  * `LearningSessionDetailDTO = LearningSessionDTO + artifacts: ArtifactDTO[]`。
  * `ArtifactDTO { id, session_id: string | null, title, kind: 'lesson' | 'document', format, path, block_count, created_at, updated_at }`；`ArtifactDetailDTO = ArtifactDTO + audio_ready: boolean + content: string`。
  * `AccountDTO { id, username, created_at }`；`AuthState { account: AccountDTO | null, ws_token: string }`。
  * `TestTtsResult { ok, message, audio: AudioReadyPayload | null }`。
* 已删除通道与契约：`skills*`、`lesson*`、`quiz*`、`interaction*`、`checkpoint*`、`sessionCreateFromArtifact`、`sessionSaveQuizUi`、`artifactAudio`、`prompt:get` / `prompt:save`；`lesson.schema.ts`、`progress.schema.ts` 已删除。

---

## 5. 本地数据库设计（SQLite + Drizzle） `[已实现]`

数据库文件：`userData/ai-tutor.db`，开启 WAL。共 11 张表：`accounts`、`app_settings`、`models`、`pi_sessions`、`learning_sessions`、`artifacts`、`session_artifacts`、`chat_messages`、`skill_configs`、`mcp_servers`（`skill_configs` 为兼容保留旧表）。

### 5.1 `accounts`
| 列 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | 账户 id |
| `username` | TEXT | 用户名 |
| `password_salt` | TEXT | 随机盐 |
| `password_hash` | TEXT | scrypt 哈希（十六进制） |
| `created_at` | INTEGER | 创建时间 |

### 5.2 `app_settings`（单行 `id = 1`）
| 列 | 类型 | 默认 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | INTEGER PK | - | 固定 1 |
| `speech_rate` | REAL | 1.0 | 语速 0.8~1.5（界面固定 1.0） |
| `auto_play_audio` | INTEGER | 1 | 自动朗读开关（保留字段，未用于自动播放） |
| `tts_voice` | TEXT | `zh-CN-XiaoxiaoNeural` | 音色 |
| `current_account_id` | TEXT | `''` | 记住的登录账户 |
| `enabled_tools` | TEXT | `''` | 启用的工具名 JSON 数组，空串=全部启用 |
| `enabled_plugins` | TEXT | `''` | 启用的插件 id JSON 数组，空串=全部启用 |
| `agents_md` | TEXT | `''` | `AGENTS.md` 内容 |
| `thinking_level` | TEXT | `medium` | 思考强度 |
| `retry_enabled` | INTEGER | 1 | 失败重试开关 |
| `compaction_enabled` | INTEGER | 1 | 上下文压缩开关 |
| `compaction_threshold` | INTEGER | 80 | 压缩阈值百分比（10~95） |
| `current_model_id` | TEXT | `''` | 全局当前模型 id |
| `current_model_name` | TEXT | `''` | 全局当前模型名 |

旧版单条模型列（`base_url` / `encrypted_api_key` / `model_name` / `context_window`）不在 Drizzle schema 中，仅由 `ensureDefaultModels` 用原生 SQL 兜底读取并迁移到 `models`。

### 5.3 `models`
| 列 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | 模型配置 id |
| `name` | TEXT | 配置名称 |
| `base_url` | TEXT | 接口地址 |
| `encrypted_api_key` | TEXT | 加密后的 API Key |
| `model_names` | TEXT | 模型名 JSON 数组（默认 `[]`） |
| `context_window` | INTEGER | 上下文窗口（默认 128000） |
| `created_at` | INTEGER | 创建时间 |

### 5.4 `learning_sessions`（会话）
| 列 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | 会话 id |
| `owner_id` | TEXT | 所属账户 |
| `subject` | TEXT | 历史字段，当前写空串 |
| `chapter` | TEXT | 会话标题（首条消息前 60 字） |
| `status` | TEXT | 历史字段，当前固定 `IN_PROGRESS` |
| `artifact_id` | TEXT | 默认产物 id（历史字段，当前不再写入） |
| `artifact_path` | TEXT | 默认产物路径（历史字段，当前不再写入） |
| `model_id` | TEXT | 本会话选中的模型 id，空串用全局 |
| `model_name` | TEXT | 本会话选中的模型名 |
| `quiz_state_json` | TEXT | 仅兼容保留，代码不再写入/读取 |
| `quiz_ui_json` | TEXT | 仅兼容保留，代码不再写入/读取 |
| `checkpoint_block_id` | TEXT | 仅兼容保留，代码不再写入/读取 |
| `parent_session_id` | TEXT | 父会话 id（分支会话指向来源会话），空串表示顶层普通会话；不限层级 |
| `branch_from_message_id` | TEXT | 分叉点消息 id（父会话中的那条消息），空串表示非分支会话 |
| `pinned_at` | INTEGER | 置顶时间戳（毫秒），0 表示未置顶；置顶会话在列表与分组内排最前 |
| `unread_at` | INTEGER | 未读时间戳（毫秒），0 表示已读；回复处理结束后写入，打开会话后清零 |
| `created_at` / `updated_at` | INTEGER | 时间戳；新消息落库与截断时更新 `updated_at` |

### 5.5 `artifacts` 与 `session_artifacts`
`artifacts`：
| 列 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | 产物 id |
| `owner_id` | TEXT | 所属账户 |
| `session_id` | TEXT | 源会话 id，空串表示源对话已删除 |
| `title` | TEXT | 标题 |
| `kind` | TEXT | `document` 为当前产物；历史 `lesson` 仅兼容展示 |
| `format` | TEXT | `md` / `html`；历史 `lesson` 仅兼容展示 |
| `path` | TEXT | 库内虚拟路径 `artifacts/<id>/<文件名>` |
| `content` | TEXT | 文档正文（当前只写此列） |
| `blocks_json` | TEXT | 仅兼容保留，代码不再写入/读取 |
| `narration_json` | TEXT | 仅兼容保留，代码不再写入/读取 |
| `audio_ready` | INTEGER | 仅兼容保留，代码不再写入/读取 |
| `pinned_at` | INTEGER | 置顶时间戳（毫秒），0 表示未置顶；置顶产物在列表与分组内排最前 |
| `created_at` / `updated_at` | INTEGER | 时间戳 |

`session_artifacts`：`session_id` + `artifact_id`（联合主键，幂等插入）、`created_at`。

### 5.6 `chat_messages`
| 列 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | 消息 id |
| `session_id` | TEXT | 所属会话 |
| `role` | TEXT | `user` / `assistant` |
| `kind` | TEXT | `text` / `artifact` |
| `content` | TEXT | 正文（产物消息为产物标题） |
| `artifact_id` | TEXT | 产物消息对应产物 id，可为 NULL |
| `artifact_path` | TEXT | 产物消息对应产物路径 |
| `trace_json` | TEXT | 思考过程 JSON 数组，空串表示无记录 |
| `trace_ms` | INTEGER | 思考过程耗时（毫秒） |
| `created_at` | INTEGER | 创建时间 |

`appendChatMessage` 规则（`library.ts`）：`content.trim()` 为空且 `trace.items` 为空时直接返回空串不落库；只要 trace 有 items 就落库（正文允许为空）；`trace_json` 仅在 items 非空时写入，`trace_ms` 仅在 items 非空时写入（四舍五入、不小于 0）；落库同时更新 `learning_sessions.updated_at`。

### 5.7 `pi_sessions`、`mcp_servers`、`skill_configs`
* `pi_sessions(session_id PK, content, updated_at)`：每个会话一份 Pi JSONL 全文；运行时写到 `userData/pi-agent/sessions/<sessionId>.jsonl`，会话重建或截断时以库内内容为准。
* `mcp_servers(id PK, name, encrypted_config, enabled, created_at)`：`encrypted_config` 为整段配置加密后的密文。
* `skill_configs(id PK, name, dir_path, enabled, files, created_at)`：旧表，仅兼容保留，代码不再写入/读取。

### 5.8 数据关系与兼容策略 `[已实现]`
* 账户 → 会话（`learning_sessions.owner_id`）、产物（`artifacts.owner_id`）按 `owner_id` 隔离；旧数据在首次启动时归属 `root`。
* 会话 ↔ 产物多对多（`session_artifacts`）；删除会话只解绑，产物保留。
* 消息属于会话（`chat_messages.session_id`），无外键约束，按会话归属校验。
* 旧表旧列只保留不 DROP：`skill_configs` 表、`learning_sessions` 的答题与检查点列、`artifacts` 的 `blocks_json` / `narration_json` / `audio_ready` 与历史 `kind = 'lesson'` 记录；历史产物在资料库只读展示，`block_count` 由 `blocks_json` 解析计算。
* 删除账户时清理其 `session_artifacts`、`chat_messages`、`learning_sessions`、`artifacts` 与 `userData/audio-cache/<artifact.id>`。

---

## 6. IPC 接口规范（`src/preload` → `window.tutorApi`）

### 6.1 invoke 通道（Renderer → Main，37 个） `[已实现]`

| 分组 | 通道 | 说明 |
| :--- | :--- | :--- |
| 登录与账户 | `auth:current` | 当前登录态（公开通道） |
| | `auth:login` | 登录（公开通道），返回账户与 `ws_token` |
| | `auth:logout` | 退出登录（公开通道），清空令牌并断开全部 WS 连接 |
| | `accounts:list` | 账户列表 |
| | `accounts:create` | 创建账户（用户名 1~30、密码 6~64） |
| | `accounts:delete` | 删除账户（禁止删 `root` 与当前账户） |
| 设置与语音 | `settings:get` | 读取 `AppSettingsDTO` |
| | `settings:save` | 保存语速/自动朗读/音色 |
| | `settings:test` | 测试模型连通性 |
| | `speech:test` | 试听音色（固定文本） |
| | `speech:speak` | 合成主对话朗读音频（`source: 'temp'`） |
| MCP | `mcp:list` / `mcp:save` / `mcp:delete` / `mcp:test` / `mcp:import` | 列表、保存、删除、测试、JSON 导入 |
| 模型 | `models:list` / `models:save` / `models:delete` / `models:select` | 模型配置 CRUD 与会话/全局选择 |
| Agent 设置 | `agent:settings:get` / `agent:settings:save` | `AGENTS.md`、思考强度、压缩、重试 |
| 工具与插件 | `tools:get` / `tools:save` | 内置工具开关（非 Windows 隐藏 PowerShell） |
| | `plugins:get` / `plugins:save` | 插件开关 |
| 会话 | `sessions:list` / `sessions:get` / `sessions:delete` / `sessions:delete-many` / `sessions:messages` | 会话列表、详情、删除、批量删除、消息列表 |
| 产物 | `artifacts:list` / `artifacts:get` / `artifacts:read-by-path` / `artifacts:rename` / `artifacts:delete` / `artifacts:delete-many` | 产物列表、详情、按路径读取、重命名、删除、批量删除 |
| 本地文件 | `local-file:open` | 用系统默认程序打开本机文件（`shell.openPath`） |
| | `local-file:open-ways` | 列出可打开该本机文件的应用（仅 macOS，返回 `{ name, path, icon }[]`，最多 12 个） |
| | `local-file:open-with` | 用指定 `.app` 路径打开本机文件（`open -a`） |
| | `local-file:reveal` | 在系统文件管理器中定位该文件（`shell.showItemInFolder`） |
| | `session-window:open` | 把会话开成独立窗口（先 `assertSessionOwned`，同一会话已开时聚焦已有窗口） |
| | `sessions:branch` | 以某条消息为界分支创建新会话（生成中拒绝；事务复制消息/图片/产物绑定，Pi 上下文截断到该轮结束写给新会话） |
| | `sessions:set-pinned` | 会话置顶/取消置顶（`{ id, pinned }`，先 `assertSessionOwned`；只改 `pinned_at`） |
| | `artifacts:set-pinned` | 产物置顶/取消置顶（`{ id, pinned }`；只改 `pinned_at`） |
| | `sessions:mark-read` | 会话标记已读（清 `unread_at`，先 `assertSessionOwned`） |

* 所有通道经 `ipc/index.ts` 的 `handle` 包装：除 `auth:current` / `auth:login` / `auth:logout` 外都先 `requireAccountId()`；异常记录日志后抛给渲染进程。
* 对话与流式推送不走 IPC，统一走 Agent WebSocket。

### 6.2 IPC 事件 `[已实现]`
* 单向 `log:client-error`：渲染进程把 `window` 的 `error` / `unhandledrejection` 消息发给主进程写入日志。

### 6.3 桥接接口 `TutorBridgeApi` `[已实现]`
`window.tutorApi` 暴露：`agentWsUrl`；`getAuthState` / `login` / `logout` / `listAccounts` / `createAccount` / `deleteAccount`；`getSettings` / `saveSettings` / `testConnection` / `testTts` / `speak`；`listMcpServers` / `saveMcpServer` / `deleteMcpServer` / `testMcpServer` / `importMcpServers`；`listModels` / `saveModel` / `deleteModel` / `selectModel`；`getAgentSettings` / `saveAgentSettings`；`getTools` / `saveTools` / `getPlugins` / `savePlugins`；`listSessions` / `getSession` / `deleteSession` / `deleteSessions` / `listSessionMessages`；`listArtifacts` / `getArtifact` / `readArtifactByPath` / `renameArtifact` / `deleteArtifact` / `deleteArtifacts`；`getChatImage` / `getFilePathForFile` / `openLocalFile` / `getLocalFileOpenWays` / `openLocalFileWith` / `revealLocalFile` / `openSessionWindow` / `branchSession` / `setSessionPinned` / `setArtifactPinned` / `markSessionRead`。共 37 个方法与 37 个 invoke 通道一一对应（`auth:current` 对应 `getAuthState`）。

### 6.4 Agent WebSocket 协议 `[已实现]`
* 地址：`ws://127.0.0.1:17321`（`AI_TUTOR_WS_PORT` 可覆盖）；连接必须带 `?token=<wsToken>`，校验失败 `close(4001, 'UNAUTHORIZED')`。
* 连接成功下发 `{ type: 'hello', payload: { protocol: 1, server: 'ai-tutor' } }`。
* 每条消息再次校验 token，失败返回 `response { ok: false, error: { code: 'UNAUTHORIZED', message: '登录已失效，请重新登录' } }` 并关闭连接；二进制帧返回 `UNKNOWN`「暂不支持二进制帧」。
* 客户端消息（4 条）：
  * `ping` → `response` 结果 `{ pong: true }`。
  * `conversation:send` → 见 3.1；成功返回 `ConversationReply`，失败返回 `ok: false`（部分正文与思考过程先落库并广播 `session:updated`）。
  * `session:state`（`{ session_id }`）→ `{ session_id, streaming, pendingConversations }`。
  * `interrupt`（`{ session_id? }`）→ 中止当前会话（或全部）请求，返回 `{ interrupted: count }`。
* 服务端事件（5 个）：`hello`、`response`、`session:updated`（`payload: { session_id }`）、`session:created`（`payload: { session_id }`）、`chat:trace`（`payload: ChatTracePayload`）。
* 错误应答：`LessonError` 取 `{ code, message }`；其它异常映射 `{ code: 'UNKNOWN', message }`；未知请求类型抛 `UNKNOWN`「未知的请求类型：<type>」。
* 并发与生命周期：`activeControllers: Map<sessionId, Set<AbortController>>`；所有客户端断开 10 秒宽限后统一 abort；渲染端断线 1.5 秒自动重连。

---

## 7. 语音子系统

### 7.1 合成链路 `[已实现]`
* 入口：`synthesizeSpeech(text, voice, rate, blockId, section = null, channel = 'temp')`。
* 本地音色（`huihui-local`）：`runWithTtsLimit` 内调用 `synthesizeLocalSpeech`，PowerShell 调 `System.Speech.Synthesis.SpeechSynthesizer`（`Microsoft Huihui Desktop`），`Rate = clamp(round((rate - 1) * 12), -10, 10)`，文本 Base64 传参，输出临时 wav，返回 `mime_type: 'audio/wav'`，用后删临时文件。
* 在线音色：`node-edge-tts`（`rate` 转百分比 `+N%` / `-N%`，`pitch +0Hz`），写 `userData/audio-cache/<uuid>.mp3` 后读为 base64，`mime_type: 'audio/mpeg'`，用后删临时文件；单次超时 20 秒，最多 3 次尝试，429 按 1s、2s 退避。
* `testTts(voice, rate)`：固定文本「你好，我是你的 AI 老师，这是语音试听。」，成功返回 `{ ok: true, message: '语音合成成功，正在播放试听', audio }`，失败返回 `{ ok: false, message: '语音合成失败，请检查网络连接后重试', audio: null }`。
* `ttsLimiter.ts`：全局上限 4、单通道上限 2，先取通道令牌再取全局令牌；通道为 `course` / `temp`，当前只用 `temp`。

### 7.2 朗读文本处理 `[已实现]`
* `shared/utils/text.ts` 的 `textToSpeech`：去除 Markdown 标记；`$...$` 公式转口语（分数读「den 分之 num」、根号、幂「的平方/立方/N次方」、常用符号口语化）。
* `stripLatexForDisplay`：把 LaTeX 转为可读纯文本，供卡片与聊天显示。

### 7.3 音频播放与缓存 `[已实现]`
* `renderer/src/audio/audioQueue.ts` 只保留 `playChatReply(messageId, payload, callbacks)` 与 `stopChatReply()`：同一时间只播一条，新语音抢占旧语音；`base64ToBlob` 转对象 URL 播放，结束或失败后清理并回调 `onEnd`。
* 不再有课程音频预生成、按产物缓存音频、课程队列、临时语音优先队列与倍速播放。
* 音频缓存目录 `userData/audio-cache/` 仅存合成过程中的临时文件，`finally` 中删除。

---

## 8. 提示词与 Agent 设置

### 8.1 无技能、无系统提示词 `[已实现]`
* 根目录技能目录与 `lecture/rules/*.md` 已删除；`shared/schemas` 中无技能配置；设置页无 Skill 页签；数据库 `skill_configs` 旧表仅保留。
* `buildPiResourceLoader`（`agent/client.ts`）：`additionalSkillPaths: []`、`additionalExtensionPaths: 启用的插件入口`、`noExtensions: true`、`noPromptTemplates: true`、`noThemes: true`、`noContextFiles: true`、`systemPromptOverride: () => ''`、`appendSystemPromptOverride: () => []`。
* 唯一提示词来源：`app_settings.agents_md`，经 `agentsFilesOverride` 作为内存中的 `AGENTS.md` 注入（留空不注入）。

### 8.2 工具与插件 `[已实现]`
* 平台附加工具：`getPlatformExtraTools()` 在非 Windows 返回 `+grep` / `+find` / `+ls`，Windows 另加 `+powershell`。
* 关闭的工具经 `getDisabledTools()` 传给 Pi 的 `excludeTools`；`a2ui` 与 `save_artifact` 由 `buildCustomTools(sessionId)` 按工具开关注册。
* 插件：`resolveEnabledPluginExtensions()` 按 `PLUGIN_DEFINITIONS` 拼 `app.getAppPath()/node_modules/<packageName>/<entry>`，存在的入口加入 `additionalExtensionPaths`。
* MCP：`syncMcpServersToPiAdapter(agentDir)` 把启用的 MCP 配置写入 Pi 适配器配置，由 `pi-mcp-adapter` 暴露工具。

### 8.3 模型 provider 与运行参数 `[已实现]`
* `resolveProviderBaseUrl`：去掉尾部 `/chat/completions`，缺版本号补 `/v1`。
* `createPiModel`：`contextWindow` 下限 4096（不足按 128000 处理）；`maxTokens = min(16384, max(512, floor(contextWindow / 4)))`；注册 provider `ai-tutor`（`api: 'openai-completions'`，模型 `input: ['text', 'image']`，`reasoning: true`）；把 `AI_TUTOR_PI_*` 环境变量与 `extensions/ai-tutor-provider.js` 写入 agent 目录供子 agent 进程复用。
* `createPiSettingsManager`：`reserveTokens = max(1000, round(contextWindow * (100 - threshold) / 100))`、`keepRecentTokens = min(20000, round(contextWindow * 0.25))`、`compaction: { enabled, reserveTokens, keepRecentTokens }`、`retry: { enabled, maxRetries: 2 }`。
* `ensureChatSession` 签名（sha1）：`{ baseUrl, model, contextWindow, apiKey sha1, mcpConfig, extensionPaths, disabledTools, agentSettings }`，变化则销毁旧会话并按 `pi_sessions` 内容重建。
* 常驻会话监听：`message_update`（`text_delta` / `thinking_delta`）、`tool_execution_start/update/end`、`message_end`（记录 `stopReason` / `errorMessage` 并写 trace error）、子 agent 事件解析（`normalizeSubagentModel` 去掉 `ai-tutor/` 前缀并把 `:low` 等映射为中文档位）、联网工具成功提取 URL 写入 trace source；任何事件触发 `onActivity` 重置空闲超时。
* `promptChatSession`：空闲超时默认 180000ms；用户打断等待 `ABORT_GRACE_MS = 1500` 毫秒强制收尾；`busy` 时新消息最多等 1 秒后丢弃旧会话重建；`composeFinalText()` 拼接正文与 `a2ui` 代码块；异常时用 `composeFinalText()` 补 `partialText`。

---

## 9. 错误码与异常处理 `[已实现]`

| 错误码 | 触发场景 | 默认文案 |
| :--- | :--- | :--- |
| `NOT_CONFIGURED` | 未配置模型 / 模型不可用 | 请先在设置中配置模型（接口地址、API Key 与模型名称） |
| `INVALID_API_KEY` | 401/403/unauthorized/invalid api key | API Key 无效或没有访问权限，请前往设置检查 |
| `INSUFFICIENT_BALANCE` | 402/429/quota/balance/rate limit | 账户余额不足或请求被限流，请检查账户状态 |
| `TIMEOUT` | 空闲超时或网络超时 | 模型接口请求超时，请检查网络后重试 |
| `NETWORK_ERROR` | DNS/连接/网络类错误 | 网络请求失败，请检查接口地址与网络连接 |
| `MODEL_ERROR` | 模型返回错误、空回复、404 等 | 模型接口返回错误：<错误摘要> / 模型接口未返回内容 |
| `INTERRUPTED` | 用户点击停止或强制收尾 | 已打断当前回答 |
| `TTS_FAILED` | 前端语音合成/播放失败（前端设定） | 语音暂时没合成出来，不影响看文字，点「重试语音」再试一次 |
| `UNKNOWN` | 未分类错误、未知 WS 请求类型 | 操作失败，请重试 / 未知的请求类型：<type> |
| `PARSE_ERROR` | 仅保留在 `LessonErrorCodeSchema` 枚举中 | 当前代码未使用 |

* `LessonError`（`agent/client.ts`）：`code`、`message`、`partialText`（停止/报错/超时前已生成的部分正文，供落库；正常返回为空串）。
* 模型流中途 `stream ended without finish_reason` 且已有正文时按正常回复处理，不当作错误。
* 错误提示条：`NOT_CONFIGURED` 提供「去设置」，`TTS_FAILED` 黄色警告并提供「重试语音」，其余红色提示；均提供「关闭」；`INTERRUPTED` 静默不提示。
* IPC 与 WS 统一捕获异常并记录日志，不向渲染进程暴露堆栈。

---

## 10. 日志与安全 `[已实现]`

* `src/main/logger.ts`：日志写 `app.getAppPath()/logs/app.log`；异步队列写入；单份 5MB、保留 3 份滚动（`app.log` + `app.log.1` ~ `app.log.3`）；级别 `INFO` / `WARN` / `ERROR`，格式 `[时间] [级别] [作用域] 消息 详情`。
* 脱敏：`sk-` 开头密钥、`Bearer` 令牌、`api_key` / `authorization` / `password` / `passwordHash` / `passwordSalt` / `encryptedApiKey` / `token` / `ws_token` 字段统一替换为 `***`。
* 渲染进程错误经 `log:client-error` 转发写入日志。
* 安全：`contextIsolation: true`、`nodeIntegration: false`；API Key 与 MCP 配置用 Electron `safeStorage` 异步接口加密（不可用时保存报错）；返回前端的 DTO 只给 `apiKeyMasked`；HTML 产物在沙箱 iframe 中渲染。
* 待加固风险：`marked` 渲染对话消息时未做 HTML 净化（`dangerouslySetInnerHTML` 路径），需评估是否引入净化；本地语音通过 PowerShell Base64 传参，不直接拼接命令文本。

---

## 11. 优化设计（`[待实现]` / `[待确认]`）

### 11.1 语音输入（电话模式） `[待确认]`
* 协议已预留二进制帧与 `voice:start` / `voice:end`，当前未实现；V1.0 不做。

### 11.2 日志与渲染安全加固 `[待实现]`
* 日志已异步化、脱敏与滚动；Markdown 渲染的 HTML 净化待确认是否引入额外依赖。

### 11.3 清理遗留代码 `[待实现]`
* 见第 13 节待清理清单。

### 11.4 时延指标 `[已确认目标]`
* 首个可见反馈（用户消息 + 思考中）300ms 内出现；思考过程节流 120ms；流式正文随模型输出更新。

### 11.5 历史优化项状态
* `[已移除]` 交互事件契约强类型化、变式题按需生成与轮次上限、错题 `is_resolved` 判定、「太快了 / 太简单」节奏偏好、课程首播与检查点恢复。
* `[已实现]` 会话与产物只保留绑定关系、语音播放独占与抢占、日志脱敏与滚动、播放跟随滚动（含思考面板）、界面组件化与统一浅色风格、Pi Agent 常驻会话与 Agent WS 改造、页面刷新状态恢复、新会话首条消息立即落库、思考过程渲染与随消息落库、停止/报错/超时保存部分正文与思考过程、精简为仅保留主对话。

---

## 12. 测试与验证方式 `[已实现]`
* 类型检查：`npx tsc --noEmit`。
* 构建：`npx electron-vite build`（等价 `npm run build`）。
* 开发运行：`npm run dev`，渲染进程可通过 `http://127.0.0.1:9222` 调试。
* WS 验证：带 `?token=` 连接 `ws://127.0.0.1:17321`，发送 `ping` 应返回 `response` `{ pong: true }`；无 token 应被 `4001` 关闭。
* 日志验证：查看 `logs/app.log` 中的 WS、IPC、Chat 作用域日志。
* 手动回归：见 `doc/开发手册/关键机制速查.html` 第三节。

---

## 13. 已知问题与待清理 `[已实现]`

### 13.1 待清理项 `[待实现]`
| 项 | 位置 | 说明 |
| :--- | :--- | :--- |
| 未使用文件 | `src/main/agent/sender.ts` | 旧的 `AgentSender` 接口，无引用 |
| 未使用工具 | `shared/utils/jsonScan.ts` | 旧的 `JsonValueScanner` 流式卡片解析器，无引用 |
| 旧生成中标记 | `src/main/services/sessionActivity.ts` 的 `markGenerating` / `clearGenerating` | 课程生成遗留，当前仅 `isGenerating` 被 `session:state` 读取，恒为 false |
| 未生效设置 | `AppSettingsDTO.autoPlayAudio` | 存库但对话朗读不自动触发 |
| 历史契约字段 | `AudioReadyPayload.source` 的 `course` 分支、`index` / `pause_ms` / `checkpoint`；`ttsLimiter` 的 `course` 通道 | 当前只用 `temp` |
| 未使用错误码 | `LessonErrorCodeSchema` 的 `PARSE_ERROR` | 无代码引用 |
| 未使用组件 | `components/layout/Mascot.tsx`、`components/chat/Suggestion.tsx` | 无引用 |
| 历史注释 | `client.ts` 的 `runPiAgent` 注释、`ttsLimiter.ts` 注释仍提课程 | 注释与现状不符 |

### 13.2 已知问题 `[已实现]`
* K1：单实例，WS 端口固定 17321（可用环境变量覆盖），同端口被占用时启动失败。
* K2：Pi 会话重建开销较大（模型配置、MCP、插件、工具开关、Agent 设置任一变化都会重建）。
* K3：会话标题取首条消息前 60 字，修改首条消息后标题不自动更新。
* K4：消息列表无分页上限，长会话一次全量加载。
* K5：Markdown 渲染未做 HTML 净化（见 10 节）。
* K6：界面语速固定 1.0，契约支持 0.8~1.5 但无控件。
* K7：`artifacts` 历史 `kind = 'lesson'` 仅兼容展示，`blocks_json` 解析失败时 `block_count` 为 0。
* K8：`AGENTS.md` 只在会话重建时生效（修改后签名变化会自动重建，但已在进行中的一轮不回溯）。

---

## 14. 登录、鉴权与账户数据隔离 `[已实现]`
* 首次启动创建默认账户 `root` / `123456`，并把 `owner_id = ''` 的历史产物与会话回填给 `root`。
* 密码：`scryptSync(password, salt, 32)` 十六进制哈希，校验用 `timingSafeEqual`。
* 登录态：`app_settings.current_account_id` 记住账户；`wsToken` 仅存主进程内存，每次登录用 `randomUUID()` 轮换；`getWsToken()` 对已记住但未签发的情况补发；`logout()` 清空令牌并断开全部 WS 连接。
* WS 鉴权：连接与每条消息都校验 `token === wsToken` 且当前有登录账户。
* IPC 鉴权：除 `auth:current` / `auth:login` / `auth:logout` 外，`handle` 包装器先 `requireAccountId()`。
* 数据隔离：`learning_sessions`、`artifacts` 按 `owner_id` 过滤；消息与绑定关系通过会话归属校验（`assertSessionOwned` / `isSessionOwned`）；跨账户访问视为不存在（「会话不存在或无权访问」「产物不存在或无权访问」）。
* 账户管理：`accounts:list` / `accounts:create` / `accounts:delete`；禁止删除 `root` 与当前登录账户；删除账户时清理其会话、消息、产物、绑定关系与产物音频缓存。
* 渲染进程：`App.tsx` 启动调用 `getAuthState`，未登录显示 `LoginPage`；登录后按 `agentWsUrl?token=` 配置 `agentSocket`，退出登录重置状态并回到登录页。
