# 技术架构与设计文档（TDD）：AI-Tutor V1.0

> 版本：v1.2（2026-12-21）。本文档第 1~10 节与当前代码实现一致；第 11 节为评审确认的优化设计（待实现）。
> 标记说明：`[已实现]` 与代码一致；`[待实现]` 设计已定、代码未做；`[待确认]` 待产品拍板。
> 配套产品文档：`PRD.md`。

---

## 1. 架构总览与技术选型

### 1.1 设计原则 `[已实现]`
* **单进程桌面交付**：Electron 打包为独立桌面应用，用户无需安装 Node.js 或数据库。
* **本地优先**：SQLite 存业务数据，本地目录存音频缓存；密钥用系统级加密存储；仅访问用户配置的大模型接口与在线 TTS 服务。
* **共享契约**：`shared/schemas` 用 Zod 统一约束大模型输出、IPC 载荷与前端类型。
* **音画同步**：整节课文字生成完后按产物预生成音频，首批（开场 + 第一张卡片）先合成先播，播放端按段高亮与停顿。

### 1.2 技术栈清单 `[已实现]`

| 层级 | 实际选型 | 说明 |
| :--- | :--- | :--- |
| 桌面容器 | Electron 45 + electron-vite 6 | 主进程 / 预加载 / 渲染进程一体化构建；开发态开放 CDP 端口 9222 |
| 前端 | React 19 + TypeScript 7 + Tailwind CSS 3 | 组件化界面；统一浅色主题（参考 WorkBuddy：浅灰侧栏 + 纯白内容区 + 细边框 + 小圆角）；全部交互控件基于 shadcn/ui 风格基础组件（Radix：dialog / select / switch / dropdown-menu / popover / checkbox / collapsible 等）；对话页按 shadcn AI Elements 模式组合（components/ui 下 message / bubble / message-scroller / trace / input-group / attachment，滚动容器用 `@shadcn/react/message-scroller`） |
| 状态管理 | Zustand 5 | `useLessonStore`（学习状态机）、`useSettingsStore`；界面偏好（侧栏收起、分栏宽度）存 localStorage |
| 公式与文本 | `@shared/utils/text`（自研） | 不再用 KaTeX 渲染，卡片与聊天统一转可读纯文本与口语文本 |
| Markdown | `marked` 18 | 对话区消息渲染 |
| 主进程运行时 | Node.js + TypeScript | 教学编排、音频调度、数据存储、IPC |
| 大模型调用 | Pi Agent SDK（`@earendil-works/pi-coding-agent` 1.10） | 单次调用建内存会话（`createAgentSession` + `SessionManager.inMemory()` + `noTools: 'all'`），用设置里的 baseUrl / apiKey / model 注册自定义 provider，订阅 `message_update` 的 `text_delta` 取流式正文；不再自写 HTTP/SSE 客户端。课程生成等场景用 `DefaultResourceLoader`（`additionalSkillPaths` 指向 `textbook-tutor-and-quiz`、`diagnostic-assessment`、`quiz-authoring` 三个技能目录），调用时用 `skills: string[]` 指定技能，客户端把 SKILL.md 正文拼成 `<skill>` 块放在提示词前注入 |
| Agent 通信 | WebSocket（`ws`） | 主进程起本地 Agent WS 服务（`ws://127.0.0.1:17321`，环境变量 `AI_TUTOR_WS_PORT` 可覆盖），页面通过 `renderer/src/agent/agentSocket.ts` 请求/订阅；支持 `lesson:text-delta` 流式输出、打断、human-in-loop；二进制帧与 `voice:*` 预留语音输入（电话模式） |
| 流式卡片解析 | 自研 `JsonValueScanner`（`shared/utils/jsonScan.ts`） | 跟踪括号配对与字符串/转义：容器模式逐块切出流式卡片 JSON（`JsonBlockScanner` 包装），默认模式从整段输出中提取第一个完整 JSON（`extractJson`）；不使用 `partial-json` |
| 本地存储 | SQLite（`better-sqlite3` 13）+ Drizzle ORM 0.45 | 5 张表，建表语句 + 幂等补列 |
| 在线 TTS | `node-edge-tts` | 4 个中文在线音色，输出 mp3；429 退避重试 |
| 本地 TTS | Windows PowerShell + System.Speech | 音色 `huihui-local`（Microsoft Huihui Desktop），输出 wav，离线可用 |
| 共享校验 | Zod 4 | 卡片结构、IPC 入参、DTO |

### 1.3 目录结构映射 `[已实现]`

```text
ai-tutor/
├── PRD.md / TDD.md                     # 产品需求 / 技术设计文档
├── textbook-tutor-and-quiz/            # 《七天学案》教学参考与 SKILL.md（教学体例技能）
├── diagnostic-assessment/              # 开课前学情摸底技能 SKILL.md
├── quiz-authoring/                     # 统一题目创建规范技能 SKILL.md（同步小测/变式题/补充练习）
├── shared/
│   ├── schemas/
│   │   ├── lesson.schema.ts            # 课程目录（COURSE_OUTLINE）、四类卡片、讲稿分段、产物逐字稿
│   │   ├── event.schema.ts             # 交互事件与交互结果
│   │   ├── settings.schema.ts          # 设置、音色列表
│   │   ├── agent.schema.ts             # Agent WebSocket 协议（信封、事件名、human-in-loop、文本增量）
│   │   └── ipc.ts                      # IPC 通道名、事件载荷、DTO、Bridge 接口、输入 Schema
│   ├── types/index.ts                  # 统一导出
│   └── utils/
│       ├── text.ts                     # LaTeX 转可读文本 / 转口语
│       └── jsonScan.ts                 # JSON 括号/字符串扫描器（流式卡片切块与整段提取共用）
├── src/
│   ├── main/
│   │   ├── index.ts                    # 应用入口、窗口创建（contextIsolation）、日志与数据库初始化
│   │   ├── logger.ts                   # 日志写入 logs/app.log
│   │   ├── agent/
│   │   │   ├── client.ts               # Pi Agent 封装（流式/非流式）、错误映射、JSON 提取
│   │   │   ├── blockScanner.ts         # 流式 JSON 数组拆块
│   │   │   ├── wsServer.ts             # Agent WebSocket 服务（请求路由、流式广播、打断、human-in-loop）
│   │   │   └── sender.ts               # 教学服务向页面推送事件的最小发送接口
│   │   ├── teaching/prompt.ts          # 课程 / 变式题 / 各类答疑 Prompt
│   │   ├── services/
│   │   │   ├── lesson.ts               # 课程生成（含学情档案适配）、逐字稿汇总、首批与后台音频推送；支持复用纯聊天会话开课
│   │   │   ├── conversation.ts         # 普通对话入口与开课学情摸底（意图判定、待摸底状态、摸底单轮调用）
│   │   │   ├── teaching.ts             # 交互事件路由、错题与变式、答疑语音
│   │   │   ├── lessonState.ts          # 会话内存运行时（卡片、变式、作答统计、节奏）
│   │   │   ├── audioPrebuild.ts        # 产物级音频预生成、缓存读写、朗读版本号
│   │   │   ├── speechScript.ts         # 朗读文本拼装（标题/区块标签）、段后停顿
│   │   │   ├── speech.ts               # 在线/本地 TTS 分派、429 重试、试听
│   │   │   ├── localSpeech.ts          # PowerShell 本地合成（Base64 传参）
│   │   │   ├── ttsLimiter.ts           # TTS 并发调度（全局 4，课程/临时各 2）
│   │   │   ├── settings.ts             # 设置读写、safeStorage 加解密、密钥掩码
│   │   │   ├── llm.ts                  # 测试连通性
│   │   │   └── library.ts              # 会话、聊天消息、产物、错题本、学习记录
│   │   ├── database/
│   │   │   ├── index.ts                # SQLite 初始化、WAL、建表、幂等补列
│   │   │   └── schema.ts               # Drizzle 表定义（5 张表）
│   │   └── ipc/index.ts                # 17 个 invoke 处理器（设置/语音/本地学情），统一异常日志
│   ├── preload/
│   │   ├── index.ts                    # contextBridge 暴露 window.tutorApi；渲染错误转发
│   │   └── global.d.ts                 # window.tutorApi 类型声明
│   └── renderer/src/
│       ├── App.tsx                     # 应用外壳：登录门禁 + 全局侧栏（可收起）+ 内容区页面切换 + 设置弹窗、Agent WS 事件订阅、音频队列联动
│       ├── index.css                   # 单一浅色主题 CSS 变量、细滚动条、等待三点动效、输入光标与减弱动效规则
│       ├── agent/agentSocket.ts        # 页面侧 WebSocket 客户端（请求/响应配对、事件订阅、断线重连）
│       ├── audio/audioQueue.ts         # 课程/临时双队列播放、冻结续播、倍速、检查点回调
│       ├── stores/
│       │   ├── useLessonStore.ts       # 学习页全部状态与动作
│       │   └── useSettingsStore.ts     # 设置状态
│       ├── pages/
│       │   ├── StudyPage.tsx           # 学习页：默认会话页（大标题 + 示例 + 输入框）/ 对话流 + 右侧产物面板
│       │   ├── LibraryPage.tsx         # 资料库页：标题行 + 二级页签「产物 / 错题本」切换
│       │   ├── ArtifactsPage.tsx       # 资料库「产物」页签：产物列表（宽度可拖动）与预览、重命名、删除
│       │   └── MistakeBookPage.tsx     # 资料库「错题本」页签：错题记录 / 学习记录与重练
│       └── components/
│           ├── layout/                 # AppSidebar（全局侧栏：导航 + 最近会话 + 账户菜单）、Mascot（默认页机器吉祥物）
│           ├── chat/                   # ChatComposer（Prompt Input 模式 + 附件上传）、ChatMessage（Message/Bubble + 复制/编辑/朗读/换讲法/赞踩/重试）、ChatModelMenu（模型 + 思考强度两个原生下拉 + 上下文压缩）、ChatTrace（Trace 折叠）、Suggestion、StatusBanner
│           ├── common/                 # PanelHeader、ListItem、EmptyState、ConfirmDialog、ActionButton、SurfaceCard
│           ├── settings/               # SettingsModal（搜索 + 分组导航 / 右侧卡片）、ModelPanel、AgentPanel、ToolsPanel、SkillsPanel、McpPanel
│           ├── textbook/               # LessonPreview（目录可拖动调宽 + 正文）、CourseOutlineNav、CourseOverviewCard、ArtifactPreview、四类卡片、QuizPage、QuizEntryCard、Section、NarrationLine、PlainMath
│           ├── tracker/SelectionPopover.tsx  # 划词追问气泡
│           ├── Markdown.tsx
│           └── ui/                     # shadcn 风格基础组件（button、badge、card、dialog、input、textarea、label、select、switch、slider、separator、tooltip、checkbox、dropdown-menu、popover、collapsible，以及 AI Elements 基础件 message、bubble、message-scroller、trace、input-group、attachment）
```

### 1.4 窗口与进程安全 `[已实现]`
* `BrowserWindow`：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: false`；最小尺寸 1024×720。
* 开发模式追加 `remote-debugging-port=9222` 供自动化验证。
* 渲染进程只能通过 `window.tutorApi`（非 Agent 的 IPC 能力与 WS 地址）与本地 Agent WebSocket 服务访问主进程能力。

---

## 2. 模块职责与边界 `[已实现]`

| 模块 | 职责 | 不负责 |
| :--- | :--- | :--- |
| `services/lesson.ts` | 课程会话与产物创建、流式生成卡片、逐字稿汇总、音频首批/后台推送、流结束通知 | 交互事件处理、数据库查询拼装 |
| `services/teaching.ts` | 10 类交互事件路由、答题判定与错题入库、变式题生成、答疑 LLM 调用与语音合成、聊天回复落库 | 课程初始生成、音频预生成调度 |
| `services/library.ts` | 会话/消息/产物/错题本的读写与 DTO 组装 | 调用大模型、音频 |
| `services/speech*.ts` / `ttsLimiter.ts` | 语音合成、并发限制、限流重试、本地引擎、朗读文本拼装 | 播放队列（在渲染进程） |
| `services/audioPrebuild.ts` | 逐字稿分段音频的本地缓存与预生成 | 何时播放、播放顺序 |
| `services/skills.ts` / `services/mcp.ts` | 设置页 Skill 与 MCP 配置的增删改查、压缩包导入与文件入库、把启用技能同步到 Pi 技能目录、MCP 连通性测试、向 Agent 提供 MCP 条目 | 启动子进程的常驻管理（连接跟随单次模型调用） |
| `agent/client.ts` | Pi Agent 会话调用与错误映射、JSON 提取 | 业务规则、会话状态 |
| `agent/wsServer.ts` | Agent WebSocket 服务：请求路由、流式广播、打断、human-in-loop 挂起与恢复、控制器管理 | 教学判定、模型调用细节 |
| `renderer/agent/agentSocket.ts` | WS 连接管理、请求/响应配对、事件订阅、断线重连 | 业务状态（在 store） |
| `renderer/audio/audioQueue.ts` | 双队列播放、抢占/冻结/续播、停顿、高亮回调、倍速 | 状态持久化、业务判定 |
| `renderer/stores/useLessonStore.ts` | 学习页状态机（生成、讲课、检查点、费曼、答题、产物、错误） | DOM 渲染与音频元素操作 |
| `renderer/components/ui/*` | shadcn/ui 风格基础组件（Radix 封装，统一浅色主题样式）；页面、弹窗与表单只使用这一套控件 | 业务状态与判定 |
| `renderer/components/layout/AppSidebar.tsx` | 全局左侧栏：品牌、导航（新建会话 / 同步学习 / 产物 / 错题本）、最近会话列表（含批量删除）、底部账户弹出菜单 | 业务状态机与模型调用 |
| `renderer/components/common/*`、`chat/*` | 面板标题栏、列表项、空状态、确认弹窗、`ActionButton` / `SurfaceCard` 风格适配器、提示条、消息气泡、输入框等公共界面组件 | 业务状态与判定 |
| `renderer/components/textbook/*` | 卡片与区块展示、高亮、答题页交互展示 | 业务判定 |

---

## 3. 核心业务数据流

### 3.1 课程生成链路（下行） `[已实现]`

```text
[用户发送章节] renderer: startLesson(chapter)
    │ WS request { type:'lesson:start', id, payload:{ chapter } }
    ▼
main: startLesson
    ├─ 创建 artifact（id=artifactId, sessionId, title, blocks_json='[]'）
    ├─ 创建 learning_session（id=sessionId, subject/chapter 拆分, artifact_id, blocks_json='[]'）
    ├─ 写入 chat_messages（user, 章节文本）
    ├─ createRuntime(sessionId, subject, chapter, artifactId)
    └─ 立即返回 { sessionId, artifactId }；后台 runLessonGeneration
          │
          ├─ 读取设置与明文 Key → 未配置抛 NOT_CONFIGURED
          ├─ 第一步：streamChat(buildOutlineMessages(chapter))  ← 生成 1 张 COURSE_OUTLINE 目录卡片（超时 180s，可被 interrupt 取消）
          │     ├─ extractJson + normalizeOutline（补齐/去重 block_id、按四大模块排序）→ CourseOutlineBlockSchema.parse（失败抛 PARSE_ERROR）
          │     ├─ pushBlock(outline)：blocks.push / runtime.blocks.set / 写 artifacts.blocks_json / send('lesson:block-ready', outline)
          │     ├─ 失败且尚无任何卡片 → 自动重试一次
          ├─ 第二步：for kind of [KNOWLEDGE_POINT, EXAMPLE_PROBLEM, PITFALL_ANALYSIS, INTERACTIVE_QUIZ]
          │     ├─ items = outline.content.items.filter(kind===kind)，空则跳过
          │     ├─ streamChat(buildModuleMessages({ chapter, outline, kind, items, profile }))
          │     │     ├─ onDelta → WS 广播 lesson:text-delta { delta, scope:'lesson' }
          │     │     └─ onDelta → JsonBlockScanner.push → 每个完整卡片 JSON
          │     │            → 以目录条目强制对齐 type / block_id / title
          │     │            → LessonBlockSchema.parse（失败抛 PARSE_ERROR）
          │     │            → pushBlock(block)（去重、写 artifacts.blocks_json、send('lesson:block-ready')）
          │     ├─ 单个模块仅在该模块尚未产出任何卡片且抛 LessonError 时重试一次（已产卡片则失败终止，避免重复）
          │     └─ 模块产出卡片数少于目录条目 → 记录 warn（左侧目录只让已生成卡片可点）
          ├─ 写入 chat_messages（assistant, kind='artifact', artifactId）
          ├─ 汇总 narration（跳过小测非念白段；补 speech 与 pause_ms）
          │     → 写 artifacts.narration_json
          ├─ 首批 = 开场 + 第一张卡片全部段（若只有一张卡片则取前 5 段）
          │     → await prebuildNarrationAudio(artifact, firstBatch)
          │     → 逐段 send('lesson:audio-ready', {...audio, source:'course', index, pause_ms, checkpoint})
          ├─ 其余段后台 prebuildNarrationAudio（worker 2）
          │     → 完成后写 artifacts.audio_ready=1
          │     → 按索引逐段推送剩余 lesson:audio-ready
          └─ send('lesson:stream-end', { session_id })
                （已知问题：其余段非空时 then 回调内发一次、函数末尾又发一次，共两次）
```

* 检查点判定在**主进程**完成：`isCheckpointIndex(index)` 在「知识梳理/典例精讲/易错剖析」卡片最后一段正文（非念白、非衔接语）上置 `checkpoint: true`。
* 生成失败推送 `lesson:error`（含 `code`、`message`、`session_id`，语音失败额外带 `block_id`、`retry_text`）。

### 3.2 音频预生成与推送 `[已实现]`

| 项 | 规则 |
| :--- | :--- |
| 缓存目录 | `app.getPath('userData')/audio-cache/{artifactId}/{index}.mp3` + `{index}.json`（元信息，含 `speechVersion`） |
| 朗读版本 | `SPEECH_VERSION = 2`；缓存元信息版本不符或 `failed` 视为未生成 |
| 并发 | 预生成 worker = 2（`COURSE_WORKERS`）；底层 `ttsLimiter` 全局 4、课程桶 2、临时桶 2 |
| 单段失败 | 写空 mp3 与 `{failed:true}` 元信息，继续其它段；播放端推送时跳过（`readPrebuiltAudio` 返回 null） |
| 首批策略 | 首批合成完成后才推送音频；其余段全部完成后才推送剩余音频（非边生成边推送） |
| 重听 | 读预生成音频逐段推送（`source:'temp'`）；缺失时按新讲稿 `synthesizeSpeech` 即时合成并 `cachePrebuiltAudio` 写回 |

### 3.3 交互事件路由（上行） `[已实现]`

`invoke('teaching:handle-event', event)` → `handleInteraction`：

1. `handleInteractionCore` 按 `event_type` 分发；`runtime` 优先取内存，取不到从数据库恢复（`restoreRuntime`：按会话 `artifact_id` 从 `artifacts.blocks_json` 重建卡片与 `quizTotal`，产物已删除时查不到卡片；变式题与作答统计不恢复）。
2. 回复类事件通过 `sendReplyAudio`：文本先完成 → 推 `lesson:interaction-stage { stage:'text_done' }` → 用 `textToSpeech(reply.text)` 合成临时语音推 `lesson:audio-ready` → 推 `voice_done`；返回 `InteractionResult`。
3. 交互结果返回后，`handleInteraction` 把 `kind` 属于 `{EXPLANATION, FEEDBACK_CORRECT, FEEDBACK_WRONG, HINT, PACE_ACK, REPLAY}` 且 `text` 非空的回复写入 `chat_messages`（assistant）；并更新会话 `updated_at`。
   * 已知问题：交互时的用户发言只在前端 store 中即时显示，没有落库；重载会话后只剩老师回复。

| 事件 | 处理要点 | 返回 kind | 语音 |
| :--- | :--- | :--- | :--- |
| `OPTION_CLICK` | 原始题：首次作答计数；答对加入 `resolvedQuiz`，全对则 `learning_sessions.status='MASTERED'`；答错写 `mistake_records` 并记入 `runtime.quizToMistake`，**不自动生成变式题**。变式题：`retryCount+1`、答对置 `is_resolved=1`（只升不降）且加入原题的 `resolvedQuiz`；答错只记录。`text` 固定为空，`variant_quiz` 固定为 null | `FEEDBACK_CORRECT` / `FEEDBACK_WRONG` | 无 |
| `VARIANT_REQUEST` | 学生主动请求同类变式题（`active_block_id` 为当前题，可为原题或变式题）：定位原题，按 `runtime.variantCounts`（上限 `MAX_VARIANT_ROUNDS = 3`）判定；达上限返回 `variant_limit: true, variant_quiz: null`；否则 `generateVariant` 并继承错题关联（`variantToMistake` / `variantToQuiz`），返回 `variant_quiz` | `FEEDBACK_WRONG` | 无 |
| `QUIZ_EXPLAIN` | `buildQuizExplainMessages(chapter, quizJson, selectedKey)` → 解析 `{text}` → `sendReplyAudio` | `EXPLANATION` | 临时 |
| `HINT_CLICK` | 取题目 `hint`，`sendAudio` 异步合成（不阻塞返回） | `HINT` | 临时 |
| `BLOCK_REPLAY` | 小测题：`buildQuizReplayMessages`（是否已作答影响口径）→ `sendLiveAudio`；普通卡片：`sendBlockAudio` 逐段推送预生成音频 | `REPLAY` | 临时 |
| `TEXT_SELECTION_ASK` | `buildExplainMessages`，上下文为当前卡片 `content` | `EXPLANATION` | 临时 |
| `CHIP_QUESTION_CLICK` | `buildQuestionAnswerMessages` | `EXPLANATION` | 临时 |
| `CHECKPOINT_RETRY` | `buildCheckpointRetryMessages`，上下文为当前卡片 `content` | `EXPLANATION` | 临时 |
| `PACE_ADJUST` | 把 `runtime.pace` 设为 `SLOWER/FASTER` 并返回固定确认话术；该偏好通过 `prompt.ts` 的 `paceRule` 注入后续临时讲解 Prompt（`buildCheckpointRetryMessages` / `buildQuizExplainMessages` / `buildQuizReplayMessages`）；课程讲稿已预生成不回溯；重载会话后恢复 `NORMAL` | `PACE_ACK` | 临时 |
| `FEYNMAN_EXPLAIN` | `buildFeynmanMessages(chapter, context, user_message)` | `EXPLANATION` | 临时 |
| `USER_INPUT` | `completeText(..., { skills: ['quiz-authoring'] })` 加载统一出题规范技能；代码不做意图分支，只解析统一输出 `{ reply, questions? }`：`questions` 非空时把卡片规范化（`block_id` 重写为 `x-` 开头、`voice_script` 为空、最多 5 张），写入 `runtime.blocks` 与当前产物 `blocks_json`（`appendBlocksToArtifact`），逐张广播 `lesson:block-ready`，返回 `practice_block_ids` 让前端自动进入答题页；`questions` 为空则按普通答疑回复（追加「需要继续当前课程吗？」）；语音只读 `reply` | `EXPLANATION` | 临时 |

* `generateVariant`：非流式 `completeText(buildVariantQuizMessages(...))` → `extractJson` → `InteractiveQuizBlockSchema.parse`，`block_id = 'v-' + 8位随机`；只写入 `runtime.variants`（变式题只属于当前会话，落库在会话答题进度，不写入产物）。解析失败抛 `PARSE_ERROR`「变式题生成失败，请重试」。
* 错题记录字段：`wrong_key` 记首次选错项；`question_json` 存原题完整 JSON；`retry_count` 变式题每次作答与错题本重练都会 +1。

### 3.4 前端音频队列状态机 `[已实现]`

实现：`src/renderer/src/audio/audioQueue.ts`（单例 `audioQueue`）。两个队列：`courseQueue`、`tempQueue`；状态：`current`、`currentPayload`、`paused`、`courseFrozen`、`expectUserAudio`、`playbackRate`、`gapTimer`。

| 操作 | 规则 |
| :--- | :--- |
| `enqueue(course)` | 入课程队列；若当前无播放则 `playNext` |
| `enqueue(temp)` | 若当前在播/暂停的是课程音频 → 暂停并丢弃当前（`courseFrozen=true`）；若当前是暂停中的临时音频 → 丢弃当前；然后入临时队列并 `playNext`（同批连续到达的临时音频不互相打断） |
| `playNext` | 临时队列优先于课程队列（课程冻结时只取临时队列）；创建 `Audio`（base64 → Blob URL），应用 `playbackRate`；`onended` → 清当前 → 调 `onSegmentEnd(payload)`（返回 true 表示停在检查点：`courseFrozen=true`）→ 否则按 `pause_ms` 延迟后继续 |
| `pause` / `resume` / `togglePause` | 暂停/继续当前音频，保留队列 |
| `setPlaybackRate` | 0.75/1/1.5/2；作用于当前与后续音频 |
| `interruptForQuestion` | 若当前是课程音频 → 暂停并丢弃、`courseFrozen=true`；若课程队列非空 → `courseFrozen=true`；清空临时队列；通知 `canResumeCourse` |
| `resumeCourse` | 若当前是临时音频 → 丢弃；`courseFrozen=false`；若当前课程音频仍在（暂停中）直接 `resume()`，否则 `playNext()` |
| `releaseCourse` | 仅解除冻结，不打断当前临时音频（费曼点评播完后自动继续课程） |
| `freezeCourse` | 仅冻结课程队列（开播倒计时用） |
| `stopAll` | 清空两个队列与当前音频、停止定时器、清高亮回调（切换会话/新会话/卸载时调用） |
| `onSegmentEnd` | 由 `useLessonStore.onSegmentEnd` 实现：`closing` 段结束 → `enterQuiz()` 并返回 false；`checkpoint===true` → 设置检查点、按需播报检查点提示语并返回 true |
| `onActive(blockId, section)` | 播放开始时回调；在 `App.tsx` 中更新 store 的 `activeBlockId` / `activeSection`（检查点/费曼期间不清空段落高亮） |
| `onStateChange` / `onCourseReady` | 同步 store 的 `audioPlaying/audioPaused` 与 `canResumeCourse` |

store 侧补充规则（`useLessonStore`）：
* `onAudioReady`：未开启自动朗读且非用户主动触发（`markUserAudio`/`takeUserAudio`）则丢弃；开启自动朗读且首段课程音频到达（`awaitingAutoPlay`）→ 冻结课程队列、启动 3 秒倒计时；倒计时结束或点「立即播放」→ `resumeCourse`。
* `resumeCourse` 时清倒计时并重置 `canResumeCourse`。
* `continueAfterCheckpoint`：写用户消息「听懂了，继续」；35% 概率进入费曼挑战（开启自动朗读时先 `speak` 提示语，音频回来时若已跳过则丢弃）；否则清检查点并 `resumeCourse`。
* `skipFeynman`：写用户消息并 `releaseCourse`。
* `retryCheckpoint`：发送 `CHECKPOINT_RETRY`（走 `sendEvent`，会冻结课程队列）。
* 所有 `sendEvent` 交互：先 `stopAutoPlayTimer`、`interruptForQuestion`、`markUserAudio`，再按事件类型生成用户发言文案并即时写入 store（同时插入「我来看看…」占位），返回后把占位替换为正式回复。

### 3.5 答题状态机 `[已实现]`

store 字段：`quizMode`、`quizQueue: string[]`、`quizIndex`、`quizFinished`、`quizBusy`、`answers: Record<blockId, {selected, correct}>`、`variants: Record<blockId, InteractiveQuizBlock>`。

| 动作 | 规则 |
| :--- | :--- |
| `enterQuiz(blockId?)` | 以原始小测卡片（非 `v-` 开头）初始化队列，已存在的队列保留并补齐；设置 `quizMode=true` 并打开本课产物面板 |
| `submitOption(blockId, key)` | `quizBusy` 或已有答案时直接忽略；**前端先本地判对错并立即显示解析**（`answers[blockId]`），再调 `OPTION_CLICK`；不再自动接收变式题，只收尾 `quizBusy=false` 与 `mastered` |
| `requestVariant(blockId)` | 学生点「来道同类题练练」：`variantBusy=true` 后发 `VARIANT_REQUEST`；返回 `variant_quiz` 时插入当前题之后并把 `quizIndex` 切到变式题；返回 `variant_limit` 时置 `limitReached[blockId]=true`（答题页隐藏该按钮并提示先看解析去错题本）；结束置 `variantBusy=false` |
| 失败处理 | `catch` 只清 `quizBusy` 并显示错误提示；因答案已写入 `answers`，该题无法再次提交（已知问题） |
| `nextQuiz` | 末题时置 `quizFinished=true`，否则 `quizIndex+1` |
| `explainQuiz(blockId)` | 发 `QUIZ_EXPLAIN`，带 `selected_key`（取 `answers`） |
| `explainAllQuiz` | 只对队列中非 `v-` 的原始题依次 `explainQuiz`（串行等待每次返回） |
| `exitQuiz` | `quizMode=false`，回讲义 |
| `onSegmentEnd` closing | 自动 `enterQuiz()` |
| `repair/持久化` | 作答与变式题仅存在内存；刷新或重载会话后变式题不恢复（原题可重答），`variants` 清空；重载会话的 `answers` 为空（已知问题） |

`AudioQueue.playNext` 的 `onSegmentEnd` 在 `answers` 之前由 `App.tsx` 注册，与 store 解耦。

### 3.6 课程首播与答疑加载时序 `[已实现]`

```text
startLesson(chapter) → awaitingAutoPlay=true, streaming=true
  ├─ lesson:block-ready  × N  → blocks 追加，activeBlockId 取第一张
  ├─ lesson:audio-ready(首批第1段) → 冻结课程队列 + autoPlayCountdown=3
  │     └─ 倒计时到 0 / 立即播放 → resumeCourse；暂不播放 → 只停倒计时（保持冻结，可点「继续上课」）
  ├─ lesson:stream-end → 拉取产物详情补全 narration；写产物消息；streaming=false；刷新会话列表
交互提问：
  sendEvent → store 写用户消息 + 「我来看看…」占位，interactionStage='text'
  main: askLlm 完成 → interaction-stage(text_done) → interactionStage='voice'
        → sendReplyAudio 合成完成 → 推 audio-ready(temp) → interaction-stage(voice_done)
  invoke 返回 → 占位替换为回复文本，interactionStage=null
```

---

## 4. 共享数据契约（`shared/schemas`） `[已实现]`

### 4.1 教辅卡片协议（`lesson.schema.ts`）

```typescript
// 讲稿分段（兼容旧数据：整段字符串或分段数组）
export const VoiceSegmentSchema = z.object({ section: z.string(), text: z.string() })
export const VoiceScriptSchema = z.union([z.string(), z.array(VoiceSegmentSchema)])

// 产物级逐字稿段
export const NarrationSegmentSchema = VoiceSegmentSchema.extend({
  block_id: z.string().nullable().default(null),
  speech: z.string().optional(),   // 朗读文本（补标题与标签）
  pause_ms: z.number().optional(), // 段后停顿
})

// 1. 知识梳理
export const KnowledgePointBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('KNOWLEDGE_POINT'),
  title: z.string(),
  content: z.object({
    definition: z.string(),
    tips: z.array(z.string()).max(3),
    preset_questions: z.array(z.string()).max(2),
  }),
  voice_script: VoiceScriptSchema,
})

// 2. 典例精讲
export const ExampleProblemBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('EXAMPLE_PROBLEM'),
  title: z.string(),
  content: z.object({ question: z.string(), analysis: z.string(), solution: z.string() }),
  voice_script: VoiceScriptSchema,
})

// 3. 易错剖析
export const PitfallAnalysisBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('PITFALL_ANALYSIS'),
  title: z.string(),
  content: z.object({
    pitfall_name: z.string(),
    trap_question: z.string(),
    answer: z.string(),
    attention: z.string(),
  }),
  voice_script: VoiceScriptSchema,
})

// 4. 同步小测
export const InteractiveQuizBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('INTERACTIVE_QUIZ'),
  title: z.string(),
  difficulty: z.enum(['BASIC', 'APPLICATION', 'TRAP']),
  content: z.object({
    question: z.string(),
    options: z.array(z.object({ key: z.enum(['A', 'B', 'C', 'D']), text: z.string() })).length(4),
    correct_answer: z.enum(['A', 'B', 'C', 'D']),
    hint: z.string(),
    analysis: z.string(),
    attention: z.string(),
  }),
  voice_script: VoiceScriptSchema,
})

export const LessonBlockSchema = z.discriminatedUnion('type', [ ...四类 ])
```

### 4.2 音频与流事件载荷（`ipc.ts`）

| 载荷 | 字段 |
| :--- | :--- |
| `AudioReadyPayload` | `audio_id`、`block_id: string\|null`、`section?: string\|null`、`mime_type: 'audio/mpeg'\|'audio/wav'`、`data_base64`、`rate: 0.8~1.5`、`source: 'course'\|'temp'`（默认 course）、`index?`、`pause_ms?`、`checkpoint?` |
| `StreamEndPayload` | `session_id` |
| `LessonErrorPayload` | `code`（见第 9 节）、`message`、`session_id: string\|null`、`block_id?`、`retry_text?` |
| `InteractionStagePayload` | `session_id`、`stage: 'text_done'\|'voice_done'` |

### 4.3 交互事件协议（`event.schema.ts`）`[已实现，待强类型化]`

现状：`UserEventSchema = { session_id, chapter, active_block_id: string|null, event_type: 枚举10种, payload: { selected_key?, selected_text?, chip_question?, pace_direction?, user_message? } }`，payload 字段全部可选。

事件枚举：`OPTION_CLICK`、`VARIANT_REQUEST`、`HINT_CLICK`、`BLOCK_REPLAY`、`CHECKPOINT_RETRY`、`FEYNMAN_EXPLAIN`、`QUIZ_EXPLAIN`、`TEXT_SELECTION_ASK`、`CHIP_QUESTION_CLICK`、`PACE_ADJUST`、`USER_INPUT`。

问题：每种事件需要的字段不同但全部可选，校验只能靠运行时判空；`QUIZ_EXPLAIN` 依赖 `active_block_id` 定位题目。改进方案见 11.1。

`InteractionResultSchema = { kind: 'FEEDBACK_CORRECT'|'FEEDBACK_WRONG'|'HINT'|'EXPLANATION'|'PACE_ACK'|'REPLAY', text, voice_script, variant_quiz?: InteractiveQuizBlock|null, resolved?: boolean, variant_limit?: boolean, practice_block_ids?: string[] }`。

### 4.4 设置与 DTO（`settings.schema.ts` / `ipc.ts`）

* `AppSettingsDTO`：`baseUrl`、`modelName`、`speechRate`（0.8~1.5，界面固定传 1.0）、`autoPlayAudio`、`ttsVoice`、`hasApiKey`、`apiKeyMasked`。
* `ToolConfigDTO { name, label, enabled }`、`SaveToolsInputSchema { enabled: string[] }`：设置页「工具」开关的读取与保存。
* `McpImportInputSchema { json: string（≤200000） }`、`McpImportResult { imported: string[], errors: string[] }`：MCP JSON 导入的入参与结果。
* `SkillImportInputSchema { filePath?: string }`、`SkillImportResult { canceled: boolean, skill: SkillConfigDTO | null }`：技能压缩包导入的入参与结果。
* Skill / MCP 配置：`SkillConfigDTO { id, name, dirPath, enabled, createdAt }`、`SaveSkillInput`（id 可选，缺省新增）、`McpServerConfigDTO { id, name, transport:'stdio'|'http', command, args, env, url, headers, enabled, createdAt }`、`McpServerInput`（服务器名限 `[A-Za-z0-9_-]{1,40}`）、`SaveMcpInput`（id 可选）、`McpTestInput`、`McpTestResult { ok, message, tools }`。
* `TTS_VOICES`：`zh-CN-XiaoxiaoNeural`（默认）、`zh-CN-XiaoyiNeural`、`zh-CN-YunxiNeural`、`zh-CN-YunyangNeural`、`huihui-local`。
* `LearningSessionDTO`（含 `accuracy: number|null`，仅内存）、`LearningSessionDetailDTO`（+`blocks`、`narration`）、`ChatMessageDTO`、`ArtifactDTO`、`ArtifactDetailDTO`（+`blocks`、`narration`、`audio_ready`）、`MistakeRecordDTO`、`AnswerMistakeResult`、`TestTtsResult`。

---

## 5. 本地数据库设计（SQLite + Drizzle） `[已实现]`

* 数据库文件：`app.getPath('userData')/ai-tutor.db`；`journal_mode = WAL`。
* 初始化：`CREATE TABLE IF NOT EXISTS` 建 5 张表；旧库用 `ensureColumn` 幂等补列（`learning_sessions.artifact_id` / `diagnostic_json` / `owner_id` / `quiz_state_json` / `quiz_ui_json` / `checkpoint_block_id`、`artifacts.owner_id`、`mistake_records.owner_id`、`app_settings.current_account_id` / `system_prompt` / `enabled_tools` / `agents_md` / `thinking_level` / `retry_enabled` / `compaction_enabled`）。启动时 `ensureDefaultAccount()` 创建默认账号 root / 123456 并把无归属的历史数据回填给 root。无迁移版本号。

### 5.1 `app_settings`（用户设置，单行 `id = 1`）

| 字段 | 类型 | 默认 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | INTEGER PK | — | 固定 1 |
| `base_url` | TEXT | '' | 模型接口地址 |
| `encrypted_api_key` | TEXT | '' | safeStorage 异步加密后的 Base64 |
| `model_name` | TEXT | '' | 模型名 |
| `speech_rate` | REAL | 1.0 | 合成语速（界面固定 1.0） |
| `auto_play_audio` | INTEGER | 1 | 自动朗读开关 |
| `tts_voice` | TEXT | `zh-CN-XiaoxiaoNeural` | 音色 |
| `current_account_id` | TEXT | '' | 上次登录账户 id（本地记住登录态） |
| `enabled_tools` | TEXT | '' | 设置页「工具」开关：启用的内置工具名 JSON 数组，空串表示全部启用 |
| `agents_md` | TEXT | '' | 设置页「Agent」：AGENTS.md 内容，每次模型调用经 `agentsFilesOverride` 注入系统提示词 |
| `thinking_level` | TEXT | 'medium' | 思考强度（off/minimal/low/medium/high/xhigh/max），在对话框模型弹层里切换 |
| `retry_enabled` | INTEGER | 1 | 设置页「Agent」：Pi 失败重试开关 |
| `compaction_enabled` | INTEGER | 1 | 上下文压缩开关，在对话框模型弹层里切换 |
| `compaction_threshold` | INTEGER | 80 | 压缩触发阈值（占模型上下文窗口百分比），设置页「Agent」可改 |
| `current_model_id` | TEXT | '' | 全局当前模型 id（新建会话默认使用，对话框切换模型时更新） |

### 5.2 `learning_sessions`（会话）

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | UUID |
| `owner_id` | TEXT | 所属账户 id（按账户隔离） |
| `subject` | TEXT | 年级学科（由「…册」前缀拆分，可为空） |
| `chapter` | TEXT | 章节/知识点 |
| `status` | TEXT | `IN_PROGRESS` / `MASTERED` |
| `artifact_id` | TEXT | 绑定的默认产物 ID（会话不复制产物内容，卡片与念白按此 id 查 `artifacts`；产物删除后为空） |
| `diagnostic_json` | TEXT | 待完成的开课学情摸底状态 JSON（`{topic, rounds}`），空串表示无待摸底；随会话删除 |
| `quiz_state_json` | TEXT | 服务端答题进度（已答/答对/变式题列表/变式轮次计数/错题关联/已选选项/作答统计），见 `SessionQuizStateSchema` |
| `quiz_ui_json` | TEXT | 答题页 UI 进度（`{quiz_queue, quiz_index, quiz_finished}`） |
| `checkpoint_block_id` | TEXT | 当前停住的检查点卡片 id，刷新后据此恢复检查点 |
| `created_at` / `updated_at` | INTEGER | 时间戳 |

### 5.3 `artifacts`（产物）

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | UUID |
| `owner_id` | TEXT | 所属账户 id（产物按账户隔离） |
| `session_id` | TEXT | 创建该产物的会话 |
| `title` | TEXT | 标题（章节） |
| `blocks_json` | TEXT | 卡片 JSON（含学生要求的补充练习；变式题只属于会话，不写入产物） |
| `narration_json` | TEXT | 逐字稿段数组 JSON |
| `audio_ready` | INTEGER | 全部音频预生成完成标记 |
| `created_at` / `updated_at` | INTEGER | 时间戳 |

### 5.4 `chat_messages`（会话聊天消息）

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | UUID |
| `session_id` | TEXT | 所属会话 |
| `role` | TEXT | `user` / `assistant` |
| `kind` | TEXT | `text` / `artifact` |
| `content` | TEXT | 文本或产物标题 |
| `artifact_id` | TEXT NULL | `kind='artifact'` 时关联产物 |
| `created_at` | INTEGER | 时间戳 |

### 5.5 `mistake_records`（错题本）

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | UUID |
| `owner_id` | TEXT | 所属账户 id（错题本按账户隔离） |
| `session_id` | TEXT | 所属会话 |
| `chapter` | TEXT | 章节（会话 subject + chapter） |
| `question_json` | TEXT | 原题完整 JSON |
| `wrong_key` | TEXT | 最近一次选错项（同题重复答错只更新该字段，不新增条目） |
| `retry_count` | INTEGER | 变式作答 / 错题本重练次数 |
| `is_resolved` | INTEGER | 0 待巩固 / 1 已掌握 |
| `created_at` | INTEGER | 收录时间 |

### 5.6 `skill_configs`、`mcp_servers`、`models` 与 `pi_sessions`

`models`（模型配置，设置页「大模型」多条，对话框选择当前模型）：

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | UUID |
| `name` | TEXT | 显示名（对话框模型列表展示） |
| `base_url` | TEXT | 接口地址 |
| `encrypted_api_key` | TEXT | API Key（safeStorage 加密） |
| `model_name` | TEXT | 实际模型名 |
| `context_window` | INTEGER | 上下文窗口（tokens，默认 128000），用于注册模型与计算压缩阈值 |
| `created_at` | INTEGER | 创建时间 |

旧版 `app_settings.base_url / encrypted_api_key / model_name` 在启动时由 `ensureDefaultModels()` 迁移为 `models` 第一条记录；`learning_sessions.model_id` 记录会话选中的模型（空串跟随全局当前模型）。


`pi_sessions`（Pi 会话持久化，Pi 的 SessionManager 只写 JSONL 文件，这里存全文，库是唯一数据源）：

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `session_id` | TEXT PK | 聊天会话 id（与 `learning_sessions.id` 一致） |
| `content` | TEXT | Pi 会话 JSONL 全文（含压缩摘要）；每轮回复结束同步，恢复时写回运行时文件再 `SessionManager.open()` |
| `updated_at` | INTEGER | 最近同步时间 |


`skill_configs`：

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | UUID |
| `name` | TEXT | 技能名（取 SKILL.md frontmatter 的 name；内置技能为固定名单） |
| `dir_path` | TEXT | 仅兼容旧库保留，不再使用（恒为空串） |
| `enabled` | INTEGER | 1 启用 / 0 停用 |
| `files` | TEXT | 技能全部文件的文本内容，JSON：相对路径（`/` 分隔）→ 文本；只支持文本文件 |
| `created_at` | INTEGER | 创建时间 |

`mcp_servers`：

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | UUID |
| `name` | TEXT | 服务器名（字母数字下划线连字符，Pi 用它拼工具名 `mcp__<server>__<tool>`） |
| `encrypted_config` | TEXT | `safeStorage` 加密的 JSON：`{ transport, command, args, env, url, headers }` |
| `enabled` | INTEGER | 1 启用 / 0 停用 |
| `created_at` | INTEGER | 创建时间 |

### 5.7 数据关系与已知问题 `[已实现]`
* 会话删除只删 `chat_messages` 与 `learning_sessions`，产物保留；此时产物 `session_id` 指向已不存在的会话。
* 产物删除时同步清理 `session_artifacts` 关联、把绑定该产物的会话 `artifact_id` 置空并清除这些会话的内存运行时，同时删除 `userData/audio-cache/<产物id>` 音频缓存目录；删除后会话按产物 id 查询不到卡片与念白（`getSession` 返回空 `blocks`/`narration`、`artifacts` 列表不含它，`restoreRuntime` 也查不到卡片）；聊天里的产物消息与关联错题不处理。
* 账户删除时连带清理该账户名下的会话、聊天记录、会话-产物关联、产物（含音频缓存）与错题本。
* **会话与产物只保存绑定关系**：会话不保存卡片/念白副本（`learning_sessions` 无 `blocks_json` 列），卡片与念白一律按 `artifact_id` / `session_artifacts` 读 `artifacts`；卡片写入（课程生成、补充练习）只写 `artifacts.blocks_json`。旧库中遗留的 `learning_sessions.blocks_json` 列不再读写。
* 能力边界：无外键约束、无索引、无分页。改进见 11.5。

---

## 6. IPC 接口规范（`src/preload` → `window.tutorApi`）

> 课程生成、交互问答、流式推送与 human-in-loop 已全部迁移到 Agent WebSocket（见 6.2 / 6.4）；IPC 只保留非 Agent 能力。

### 6.1 invoke 通道（Renderer → Main，45 个） `[已实现]`

除 `auth:current`、`auth:login`、`auth:logout` 外，所有通道都要求已登录（`handle` 包装里先 `requireAccountId()`，未登录直接抛错）；数据读写按当前账户过滤。

| 通道 | 入参校验 | 返回 |
| :--- | :--- | :--- |
| `auth:current` | — | `{ account: AccountDTO \| null, ws_token }` |
| `auth:login` | `LoginInputSchema { username, password }` | `{ account, ws_token }`（密码错误抛中文错误） |
| `auth:logout` | — | `{ success: true }`（清登录态并断开 WS 连接） |
| `accounts:list` | — | `AccountDTO[]` |
| `accounts:create` | `AccountCreateInputSchema { username, password(≥6) }` | `{ success: true }` |
| `accounts:delete` | `{ id }` | `{ success: true }`（root 与当前登录账号不可删；删号同时清其数据） |
| `settings:get` | — | `AppSettingsDTO` |
| `settings:save` | `SaveSettingsInputSchema` | `{ success: true }` |
| `settings:test` | `TestConnectionInputSchema` | `{ ok, message }` |
| `speech:test` | `TestTtsInputSchema` | `TestTtsResult` |
| `speech:speak` | `SpeakInputSchema { text, blockId, section? }` | `AudioReadyPayload`（temp） |
| `skills:list` | — | `SkillConfigDTO[]` |
| `skills:save` | `SaveSkillInputSchema` | `SkillConfigDTO`（校验目录存在、含 SKILL.md 与 name/description、同目录去重） |
| `skills:delete` | id | `{ success: true }`（内置技能不可删除；删除数据库记录，磁盘缓存由下次同步清理） |
| `skills:import` | `SkillImportInputSchema { filePath? }` | `SkillImportResult { canceled, skill }`（filePath 缺省时主进程弹文件选择框；zip 解压到临时目录，校验 SKILL.md 的 name/description 与文本文件限制，全部文件内容写入 `skill_configs.files`，按 name 新增或覆盖并启用；与内置技能同名拒绝） |
| `mcp:list` | — | `McpServerConfigDTO[]`（配置解密后返回） |
| `mcp:save` | `SaveMcpInputSchema` | `McpServerConfigDTO`（stdio 必须有命令，http 必须 http(s) 地址，同名去重，配置加密落库） |
| `mcp:delete` | id | `{ success: true }` |
| `mcp:test` | `McpTestInputSchema` | `McpTestResult`（主进程用 `@earendil-works/pi-mcp` 真实连接、列工具后关闭，超时 15 秒） |
| `mcp:import` | `McpImportInputSchema { json }` | `McpImportResult { imported, errors }`（按 mcp.json 的 mcpServers 格式解析，按服务器名新增或覆盖，单条不合法跳过并记录原因） |
| `models:list` | — | `ModelListDTO { models: ModelDTO[], currentModelId }`（密钥只回掩码） |
| `models:save` | `SaveModelInputSchema { id?, name, baseUrl, apiKey?, modelName, contextWindow }` | `ModelDTO`（编辑时 apiKey 留空不修改；新增必须填 apiKey） |
| `models:delete` | id | `{ success: true }`（指向它的会话 model_id 清空，当前模型回落到第一条） |
| `models:select` | `SelectModelInputSchema { sessionId?, modelId }` | `{ success: true }`（记住到会话并更新全局当前模型） |
| `agent:settings:get` | — | `AgentSettingsDTO { agentsMd, thinkingLevel, compactionEnabled, retryEnabled }` |
| `agent:settings:save` | `SaveAgentSettingsInputSchema` | `{ success: true }`（保存到 `app_settings`，下一次对话重建会话生效） |
| `tools:get` | — | `ToolConfigDTO[]`（8 个内置工具及启用状态） |
| `tools:save` | `SaveToolsInputSchema { enabled: string[] }` | `{ success: true }`（保存到 `app_settings.enabled_tools`，下一次模型调用生效） |
| `sessions:list` | — | `LearningSessionDTO[]` |
| `sessions:get` | id | `LearningSessionDetailDTO \| null` |
| `sessions:create-from-artifact` | artifactId | `{ sessionId: string }`（新建会话并绑定 `artifact_id`，卡片/念白按 id 读产物，不复制到会话） |
| `sessions:delete` | id | `{ success: true }` |
| `sessions:messages` | sessionId | `ChatMessageDTO[]` |
| `sessions:save-quiz-ui` | `SaveQuizUiInputSchema { sessionId, quizQueue, quizIndex, quizFinished }` | `{ success: true }`（校验会话归属） |
| `artifacts:list` | — | `ArtifactDTO[]`（只返回当前账户的产物） |
| `artifacts:get` | id | `ArtifactDetailDTO \| null` |
| `artifacts:rename` | `RenameArtifactInputSchema` | `{ success: true }` |
| `artifacts:delete` | id | `{ success: true }` |
| `artifacts:attach-to-session` | `AttachArtifactInputSchema { artifactId, sessionId: string \| null }` | `{ success: true, sessionId }`（把已有产物关联到会话并写入产物消息；`sessionId` 为 `null` 时（新会话）先按产物标题创建会话再关联，返回实际会话 id） |
| `mistakes:list` | — | `MistakeRecordDTO[]` |
| `mistakes:get-quiz` | id | `InteractiveQuizBlock \| null` |
| `mistakes:answer` | `AnswerMistakeInputSchema` | `AnswerMistakeResult` |

所有处理器统一包裹：异常写 `logger.error('IPC', ...)` 后抛回渲染进程。

### 6.2 IPC 事件 `[已实现]`

原 Agent 相关的 5 个 IPC 推送事件已下线，改由 Agent WebSocket 广播（见 6.4，事件名保持不变）；仅保留单向日志通道 `log:client-error`（preload 转发渲染进程 `error` / `unhandledrejection`）。

### 6.3 桥接接口 `TutorBridgeApi` `[已实现]`

`shared/schemas/ipc.ts` 中的 `TutorBridgeApi`：`agentWsUrl` 常量（由 preload 根据 `AI_TUTOR_WS_PORT` 或默认端口生成）+ 6.1 的 Promise 化封装；不含 Agent 方法。

### 6.4 Agent WebSocket 协议 `[已实现]`

契约定义：`shared/schemas/agent.schema.ts`；服务端：`src/main/agent/wsServer.ts`；客户端：`src/renderer/src/agent/agentSocket.ts`。

* 监听：`127.0.0.1:17321`（`AI_TUTOR_WS_PORT` 可覆盖），仅本机回环；服务启动日志写入 `logs/app.log`。
* 鉴权：连接地址必须带 `?token=<登录签发的 ws_token>`，服务端校验失败直接关闭连接（4001）；每条消息处理前再校验一次令牌，退出登录后令牌作废并断开所有连接；涉及 `session_id` 的请求都校验会话归属，越权按无权处理。
* 帧格式：JSON 文本帧 `{ type, id?, session_id?, payload? }`；请求带 `id`，服务端回 `{ type:'response', id, ok, result?, error? }`；二进制帧与 `voice:start` / `voice:end` 预留给后续语音输入与电话模式（当前收到二进制帧回错误响应）。
* 连接时服务端先推 `hello { protocol: 1, server: 'ai-tutor' }`；事件广播给所有已连接页面（重连后可继续收到进行中的生成）。

客户端 → 服务端：

| type | payload | 说明 |
| :--- | :--- | :--- |
| `lesson:start` | `{ chapter }` | 开始课程，返回 `{ sessionId, artifactId }` |
| `conversation:send` | `{ session_id?, message }` | 普通对话入口（空会话/纯聊天会话）：Pi Agent 判定意图。`CHAT` 返回 `{ intent:'CHAT', sessionId, reply }`（已写入纯聊天会话与消息）；`LESSON` 不直接开课，先走学情摸底（见 11.15）：信息已足够时返回 `{ intent:'LESSON', sessionId, artifactId, chapter?, reply? }` 并后台生成课程，否则返回摸底问题（`intent:'CHAT'`）并记录待摸底状态，后续回答继续摸底直至产出学情档案 |
| `teaching:handle-event` | `UserEvent` | 交互事件（答题/提示/重听/划词/胶囊/重讲/节奏/费曼/提问），返回 `InteractionResult` |
| `lesson:checkpoint` | `{ block_id }` | 页面播放到检查点（或刷新后恢复检查点），通知服务端下发 `human:request` 并把检查点卡片落库；重复触发会先取消该会话旧的挂起提问 |
| `lesson:checkpoint-done` | `{}` | 学生已处理完检查点（继续/跳过/复述完成），清掉落库的待恢复检查点 |
| `human:response` | `{ request_id, answer: 'CONTINUE' \| 'RETRY' }` | human-in-loop 回答；RETRY 的服务端结果通过 `human:result` 回推 |
| `session:state` | `{ session_id }` | 查询会话进行中状态：`{ streaming, pendingInteractions, pendingConversations, pendingDiagnostic, checkpoint_block_id }`，供页面刷新后恢复（含检查点） |
| `interrupt` | `{}` | 取消该会话（或全部）进行中的模型生成；不取消挂起中的 human 提问 |
| `ping` | `{}` | 连接保活，返回 `{ pong: true }` |

服务端 → 客户端（广播事件，`type` 与旧 IPC 事件同名）：

| type | payload | 说明 |
| :--- | :--- | :--- |
| `lesson:text-delta` | `{ delta, scope: 'lesson' \| 'interaction' }` | 模型原始文本增量（流式输出） |
| `lesson:block-ready` | `LessonBlock` | 每解析出一张卡片 |
| `lesson:audio-ready` | `AudioReadyPayload` | 首批/剩余课程段、交互语音 |
| `lesson:stream-end` | `StreamEndPayload` | 课程生成与音频推送结束 |
| `lesson:error` | `LessonErrorPayload` | 课程生成失败、语音失败 |
| `lesson:interaction-stage` | `InteractionStagePayload` | 答疑文本完成 / 语音完成 |
| `human:request` | `{ request_id, kind:'checkpoint', block_id, prompt, options }` | Agent 主动提问并挂起等待（human-in-loop） |
| `human:cancel` | `{ request_id, reason }` | 挂起提问被取消（断连/服务关闭） |
| `human:result` | `{ request_id, result?, error? }` | `human:response` 为 RETRY 时，服务端重讲完成的结果或错误 |
| `session:updated` | `{}`（顶层带 `session_id`） | 会话消息已更新（交互/对话/检查点重讲完成），刷新后等待中的页面据此从数据库同步消息 |

human-in-loop 流程（检查点）：

1. 前端 `audioQueue.onSegmentEnd` 遇到 `checkpoint: true` → 发 `lesson:checkpoint` 并冻结课程队列。
2. 服务端 `handleCheckpoint` 下发 `human:request`，在 `humanWaiters` 中挂起等待。
3. 前端收到 `human:request` → 展示检查点横幅（可选语音询问）。
4. 学生点「听懂了，继续」→ 前端发 `human:response(CONTINUE)`，服务端解除挂起，前端继续费曼或续播；
   点「没听懂，再讲讲」→ 前端发 `human:response(RETRY)`，服务端复用 `CHECKPOINT_RETRY` 交互（生成讲解与语音、写聊天）并广播 `human:result`，前端用结果替换占位。
5. 连接断开或服务关闭时取消全部挂起请求并广播 `human:cancel`；`interrupt` 不取消挂起提问（允许检查点期间自由提问）。

实现要点：
* `activeControllers: Map<sessionId, Set<AbortController>>` 跟踪进行中的模型调用，`interrupt` 逐个 `abort()`；`runPiAgent` 收到 abort 抛 `INTERRUPTED`。
* 前端 `sendEvent` 若上一轮回答还在生成（`interactionStage` 非空）先发 `interrupt`；失败统一调用 `failInteraction`，`INTERRUPTED` 只清占位不报错。
* 多个应用实例会争抢 17321 端口（`EADDRINUSE` 写日志）；本地开发需要并行时用 `AI_TUTOR_WS_PORT` 错开端口。

---

## 7. 语音子系统

### 7.1 合成链路 `[已实现]`
* `synthesizeSpeech(text, voice, rate, blockId, section, channel)`：
  * `voice === 'huihui-local'` → `synthesizeLocalSpeech`（PowerShell + System.Speech，文本 Base64 传参，Rate 映射 `round((rate-1)*12)` 限制在 -10~10，输出 wav 到临时目录后读取删除）；仍走 `runWithTtsLimit(channel)` 计入并发。
  * 其它音色 → `EdgeTTS`（rate 转为 `±N%`，pitch +0Hz，timeout 20s，输出 mp3 到 `userData/audio-cache/{uuid}.mp3` 读取后删除）；429 限流最多重试 3 次（间隔 1s、2s）。
* `testTts`：固定试听文本，失败返回中文提示。
* `ttsLimiter`：全局 4，`course` / `temp` 各 2；先取通道令牌再取全局令牌。

### 7.2 朗读文本处理 `[已实现]`
* `services/speechScript.ts`：
  * `isNarrationSection`：`opening` / `closing` / `transition*`。
  * `buildSpeechText(block, section, text, isFirst)`：念白原样；否则首段加「我们来看{title}。」，再按区块加「概念定义：/解析：/解答：/注意：/温馨提示N：」，正文已带相同时不重复。
  * `pauseAfterMs(section)`：`opening 500 / definition 500 / analysis 350 / solution 350 / pitfall 400 / trap 350 / attention 600 / options 300 / closing 400 / transition* 500 / tipN 350 / 其它 350`。
* `shared/utils/text.ts`：
  * `stripLatexForDisplay`：去掉 `$`、分数转 `a/b`、根号、上下标转 Unicode、常见命令与希腊字母转符号，用于卡片与聊天显示。
  * `textToSpeech`：去 markdown 标记、`$...$` 转口语（「b 分之 a」、平方/立方/次方、正/负/等于、常见符号与希腊字母读法），用于答疑与实时讲解语音。

### 7.3 音频缓存 `[已实现]`
* 目录：`userData/audio-cache/{artifactId}/{index}.mp3|.json`；`speechVersion=2` 用于旧缓存失效。
* 试听/临时合成在 `userData/audio-cache/{uuid}.mp3`，用完删除。
* 缓存不随产物删除清理，无容量上限（见 11.5 / 11.9）。

---

## 8. 教学 Prompt 体系（`src/main/teaching/prompt.ts`） `[已实现]`

### 8.1 技能（Skill）加载方式 `[已实现]`
* `src/main/agent/client.ts` 每次模型调用用 Pi 的 `DefaultResourceLoader`：`agentDir` = `userData/pi-agent`，`additionalSkillPaths` 为 `syncEnabledSkillsToPi(agentDir)` 返回的目录（即 `userData/pi-agent/skills/<name>`），`noExtensions/noPromptTemplates/noThemes/noContextFiles` 为 true，`systemPromptOverride` 返回本次调用的 system prompt。
* 技能内容存数据库（SQLite 为唯一数据源）：`skill_configs.files` 存技能全部文件（相对路径 → 文本）。内置 4 个技能（textbook-tutor-and-quiz / diagnostic-assessment / quiz-authoring / lecture）由 `ensureBuiltinSkills()` 在启动时从应用资源目录读取并种进库（源目录解析：打包后优先 `process.resourcesPath/skills/<name>`，否则 `app.getAppPath()/<name>`；已有记录只补文件内容，不覆盖开关状态）；`builtin` 由 `BUILTIN_SKILL_NAMES` 名单判断，内置可开关、不可删除。`client.ts` 每次模型调用调用 `syncEnabledSkillsToPi(agentDir)`：按文件内容 sha1 前 16 位与 `agentDir/skills-manifest.json` 比对，内容没变且目录存在则跳过写盘，变了才重写 `userData/pi-agent/skills/<name>`；关闭或删除的技能目录在同一轮清理。同步后的目录通过 `additionalSkillPaths` 交给 Pi 原生技能加载（Pi 只认磁盘上的 SKILL.md 目录，没有内存技能源）。`lectureRule()` 从数据库读 `lecture` 技能的 `rules/<name>.md`，技能关闭时返回空串。
* **规则文本与代码解耦**：教学规则写在技能 markdown 里，`prompt.ts` 只保留 JSON 输出协议、动态数据拼接（章节/目录/学情档案/历史对话/卡片内容）与 `paceRule` 等条件片段。`lecture/rules/conversation.md` 只放行为规则，普通对话已不做意图分类、不要求 JSON 输出（原 `CONVERSATION_PROTOCOL` 已删除）；`user-input.md` 的协议仍由 `USER_INPUT_PROTOCOL` 经 `withProtocol()` 拼在规则后，技能被关闭时协议仍在。规则分布：`textbook-tutor-and-quiz/SKILL.md`（教学体例 + 软件结构化输出补充要求 + 课程目录设计要求 + 各模块衔接与讲稿要求）、`diagnostic-assessment/SKILL.md`（摸底原则 + 结构化输出要求）、`quiz-authoring/SKILL.md`（统一出题规范，含变式题）、`lecture/SKILL.md` + `lecture/rules/*.md`（讲课答疑对话规则）。
* **讲课技能 lecture**：`lecture/rules/conversation.md`（普通对话行为规则，`prompt.ts` 的 `chatSystemPrompt()` 返回它作为常驻会话的 preamble；普通对话不做意图分类，模型自由回复纯文本，`conversation.ts` 的 `chatReply(sessionId, message)` 走 `promptChatSession()` 返回正文）、`user-input.md`（已有课程答疑与自由输入，`buildUserInputMessages` 的 system 内容）、`answer.md`（答疑通用：局部答疑、提问回答、检查点重讲、换通俗讲法）、`quiz-explain.md`（讲题与重听）、`feynman.md`（费曼点评）。`prompt.ts` 的 `lectureRule(name)` 每次调用用 `getSkillFile('lecture', 'rules/'+name+'.md')` 从数据库实时读取（先判断 `isSkillEnabled('lecture')`，关闭时返回空串）。
* **系统提示词组装**：preamble 只取规则文本（来自启用的技能与代码内协议）；自定义系统提示词功能已删除（`app_settings.system_prompt` 列废弃），需要改助手行为写 AGENTS.md。
* **上下文文件 AGENTS.md（走 Pi 原生机制）**：已删除 `forceSystemPrompt` 内联扩展，系统提示词由 Pi 自己拼装。AGENTS.md 内容存 `app_settings.agents_md`，通过 `DefaultResourceLoader` 的 `agentsFilesOverride` 直接返回 `[{ path: 'AGENTS.md', content }]`（内容为空则返回空数组）；`noContextFiles: true` 保持关闭磁盘扫描，所以不会去读 cwd 上级目录里的 AGENTS.md/CLAUDE.md。Pi 会把它渲染成 `<project_context><project_instructions path="AGENTS.md">…` 段落。
* **系统提示词段落**：`systemPromptOverride` 返回规则文本作为 preamble；非空时 Pi 不会再拼默认的 coding assistant 段落，但会继续追加 `<project_context>`（AGENTS.md）、`<skills>`（有 read/bash 工具且加载了技能时）、`<model>`、`<cwd>`。preamble 为空（技能全关且没写 AGENTS.md）时 Pi 会回退成默认英文 coding assistant 提示词，这是删除 `forceSystemPrompt` 后接受的代价。
* **模型配置**：`services/models.ts` 管理 `models` 表与 `current_model_id`；`loadChatConfig()` 取全局当前模型，`loadChatConfigForSession(sessionId)` 优先取会话选中的模型（`learning_sessions.model_id`），解析出 `{ baseUrl, apiKey, model, contextWindow }` 作为 `ChatConfig`。`thinkingLevel`、`compactionThreshold`、压缩/重试开关仍在 `app_settings`，由设置页「Agent」与对话框模型弹层（`ChatModelMenu.tsx`）读写。
* **工具开关**：`tools:['+grep','+find','+ls','+powershell']`（在默认 `read/bash/edit/write` 上追加，共 8 个内置工具），再通过 `excludeTools` 排除设置页关闭的内置工具（`app_settings.enabled_tools` JSON 数组，空串表示全开；`getEnabledTools()` 读取）。纯 `+name` 修饰符列表不会过滤 MCP 工具；不要改传普通名字的 `tools` 白名单，那样会把 MCP 工具挡在模型声明之外。`cwd` 固定为 `userData/pi-agent/workspace`（不再用系统临时目录）。
* **思考强度 / 压缩 / 重试**：`SettingsManager.inMemory({ compaction: { enabled: compactionEnabled }, retry: { enabled: retryEnabled, maxRetries: 2 } })`；`createAgentSession` 的 `thinkingLevel` 取设置页值（默认 `medium`），注册模型时 `reasoning: true`。
* **多轮对话（Pi 原生会话）**：`agent/chatSession.ts` 维护 `Map<聊天会话 id, 常驻 AgentSession>`。普通对话每轮只把新用户消息交给 `session.prompt()`，上下文、压缩由 Pi 自己累积（不再把历史拼成一条 user 消息）。模型/提示词/技能/MCP/工具/Agent 设置任一变化（签名 sha1 比对）时销毁旧会话并重建，历史从 `pi_sessions` 恢复。每轮结束把 `session.sessionFile` 的 JSONL 内容同步进 `pi_sessions`（1 秒后再补一次兜底），重建/销毁前也会先同步；删除聊天会话时 `disposeChatSession()` 销毁会话并清掉库记录与运行时文件；应用退出 `before-quit` 调 `disposeAllChatSessions()`。会话运行时文件放 `userData/pi-agent/sessions/`，只是缓存。
* **MCP 挂载**：`DefaultResourceLoader` 的 `extensionFactories` 放 `createMcpExtension({ loadConfig: () => ({ servers: getEnabledMcpEntries(), errors: [] }) })`，条目 `exposure:'direct'`（工具直接声明给模型）；保留 `noExtensions:true` 只加载内联工厂、不加载磁盘扩展。创建会话后 `await session.bindExtensions({})` 触发 `session_start` 连接服务器；stdio 子进程由主进程拉起，`session.dispose()` 时回收：一次性流程（课程生成、摸底等）跟随单次调用，普通对话跟随常驻会话（会话重建、删除或应用退出时回收）。
* 技能注入：`ChatOptions.skills?: string[]`（支持同时加载多个技能）。`client.ts` 从 `DefaultResourceLoader.getSkills()` 取到 Pi 加载的技能对象，读取 `SKILL.md` 正文（`stripFrontmatter`）拼成 `<skill name=... location=...>…</skill>` 块放在用户消息前；课程生成（目录 + 各模块）传 `skills: ['textbook-tutor-and-quiz', 'quiz-authoring']`（教辅体例与课程规则 + 统一出题规范），变式题与 `USER_INPUT` 传 `skills: ['quiz-authoring']`，摸底传 `skills: ['diagnostic-assessment']`；lecture 规则由 `lectureRule()` 直接进 system，不经 `skills` 选项注入。技能中的 Markdown 输出格式由 SKILL.md 的「软件结构化输出补充要求」明确改为本软件 JSON 协议。
* 开课摸底调用（`conversation.ts` 的 `runDiagnosticTurn`）传 `skills: ['diagnostic-assessment']`。
* 其它调用（答疑、讲题、检查点重讲、普通对话意图识别）不注入技能全文，用各自的精简规则。`prompt.ts` 原 `TEACHING_RULES` 已拆为 `APP_RULES`（JSON 协议 + 补充要求）与 `VARIANT_RULES`。
* 注意：`references/考点手册 数学人教版 7a.md` 未被自动注入；工具已开放，模型可用 `read` 自行读取同步目录（`userData/pi-agent/skills/<name>`）下的引用文件。

| 构造函数 | 用途 | 规则要点 |
| :--- | :--- | :--- |
| `buildUserInputMessages` | 已有课程自由输入（答疑/出题统一入口） | 加载 `quiz-authoring` 技能；输出统一 JSON `{ reply, questions: [] }`；是否出题、出几道、怎么出题完全由 Agent 按技能自行判断，代码不做意图枚举 |
| `buildConversationMessages` | 普通对话入口的意图判定 + 回复 | 输出 JSON：`{"intent":"LESSON"}` 或 `{"intent":"CHAT","reply":"..."}`；附带历史对话；CHAT 回复 80 字以内、口语化、不超纲、闲聊引导到章节、拒绝无关话题 |
| `buildDiagnosticMessages` | 开课前学情摸底（单轮） | 传入主题、历史对话、已追问次数；输出 JSON：`{"ready":false,"reply":"问题"}` 或 `{"ready":true,"profile":{level,goal,examGoal,focus,summary},"reply":"确认语"}`；已追问达 2 次必须 ready=true |
| `buildOutlineMessages` | 第一步：系统课程目录（`COURSE_OUTLINE` 单对象） | `OUTLINE_RULES` + 可选学情档案适配块 + `OUTLINE_SCHEMA_DESCRIPTION`；固定四大模块与数量（知识梳理 3~4、典例精讲 3~4、易错剖析 2~3、同步小测 5），每条目录带 `kind` / `block_id` / `title` / `summary`，共 12~16 条 |
| `buildModuleMessages` | 第二步：按目录逐模块生成正文卡片数组 | `APP_RULES` + 可选学情档案适配块 + 模块专属 Schema（知识/典例/易错/小测）；把已确定目录与本次模块条目（`block_id`、`title`、考点）注入 user；课件衔接语分工：k1 首段 `opening`、知识末张 `transition-a`、典例末张 `transition-b`、易错末张 `transition-c`、小测末张 `closing` |
| `buildVariantQuizMessages` | 错题同源变式题 | 加载 `quiz-authoring` 技能；只要求输出单张 `INTERACTIVE_QUIZ` JSON（同知识点同类型、换数字或情境） |
| `buildQuizExplainMessages` | 主动点播讲题 | 输出 `{text, voice_script:""}`；先评所选选项再讲正确思路；150 字内 |
| `buildQuizReplayMessages` | 小测卡片重听 | 已作答讲思路与易错；未作答只给思路不剧透；100 字内 |
| `buildCheckpointRetryMessages` | 检查点重讲 | 换通俗说法或生活例子重讲核心要点；150 字内 |
| `buildFeynmanMessages` | 费曼点评 | 先肯定，再补漏/纠错最多两句；120 字内 |
| `buildExplainMessages` | 划词追问 | 聚焦选中片段，生活化拆解；120 字内 |
| `buildQuestionAnswerMessages` | 胶囊/自由提问 | 结合当前卡片上下文直接回答；仅限学习相关与身心安全话题，拒绝闲聊并引回学习；150 字内 |

答疑类统一要求 `{text, voice_script:""}`，朗读内容即为 `text`（经 `textToSpeech` 转换），`voice_script` 仅作兼容占位。Prompt 规则提到「严格控纲」，但无程序校验。

---

## 9. 错误码与异常处理 `[已实现]`

| 错误码 | 触发场景 | 中文提示（要点） |
| :--- | :--- | :--- |
| `NOT_CONFIGURED` | 未配置 baseUrl / modelName / apiKey | 请先在设置中配置大模型接口地址、API Key 与模型名称 |
| `INVALID_API_KEY` | HTTP 401/403 | API Key 无效或没有访问权限，请前往设置检查 |
| `INSUFFICIENT_BALANCE` | HTTP 402/429 | 账户余额不足或请求被限流 |
| `MODEL_ERROR` | Pi Agent 返回其他错误、HTTP 404、未返回内容 | 模型接口返回错误（错误前 120 字） |
| `TIMEOUT` | 单次调用超过 180s（测试连通性 15s） | 模型接口请求超时，请检查网络后重试 |
| `NETWORK_ERROR` | 网络异常（连接失败/复位等） | 网络请求失败，请检查接口地址与网络连接 |
| `PARSE_ERROR` | 卡片 JSON 校验失败、无有效卡片、答疑/变式解析失败 | 格式不符合规范 / 答疑内容解析失败 / 变式题生成失败 |
| `TTS_FAILED` | 语音合成失败（交互语音） | 语音暂时没合成出来，不影响看文字，点「重试语音」再试一次 |
| `INTERRUPTED` | 模型生成被用户 `interrupt` 取消 | 已打断当前回答（前端不弹提示，清掉占位） |
| `UNKNOWN` | 会话不存在、参数缺失、未支持操作等 | 具体中文说明 |

* 前端提示条按钮规则见 PRD 5.7；`TTS_FAILED` 用黄色提示条且不中断课程生成。
* 日志记录点：课程开始/完成/首批推送/预生成完成、模型请求异常与 HTTP 错误（含响应体前 300 字）、答疑/变式解析失败、语音合成失败、IPC 处理器异常、渲染进程未捕获错误。

---

## 10. 日志与安全 `[已实现，待加固]`

* **日志**：`logger.ts` 写入 `app.getAppPath()/logs/app.log`（开发态即项目根目录 `logs/app.log`），同时输出终端；`INFO/WARN/ERROR` 三级。
* **密钥**：`settings.ts` 用 `safeStorage.isAsyncEncryptionAvailable()` + `encryptStringAsync`/`decryptStringAsync`；系统密钥轮换时按 `shouldReEncrypt` 重解一次。明文 Key 只在主进程内用于请求模型，不返回渲染进程；DTO 仅返回掩码（`••••••••` + 后 4 位）。
* **已知风险**（`[待实现]` 加固项）：
  * 模型错误日志会写入上游响应体前 300 字，未做脱敏；
  * 日志文件无滚动/大小上限；
  * 本地 PowerShell 脚本直接拼 `wavPath` 与 `encodedText`（文本已 Base64，路径由 `tmpdir()` 生成，风险低）；
  * 渲染进程通过 `dangerouslySetInnerHTML` 渲染 `marked` 结果，存在提示词注入导致 HTML/XSS 的潜在风险（需确认是否做净化，见 11.7）。

---

## 11. 优化设计（`[待实现]` / `[待确认]`）

以下为 2026-12-21 评审后的优化设计。明确标注状态，未实现前不改变现有行为。

### 11.1 交互事件契约强类型化 `[待实现]`
将 `UserEventSchema` 改为 `z.discriminatedUnion('event_type', [...])`，每种事件只携带必需字段：

```typescript
const BaseEvent = { session_id: z.string(), chapter: z.string(), active_block_id: z.string().nullable() }

export const UserEventSchema = z.discriminatedUnion('event_type', [
  z.object({ ...BaseEvent, event_type: z.literal('OPTION_CLICK'), payload: z.object({ block_id: z.string(), selected_key: z.enum(['A','B','C','D']) }) }),
  z.object({ ...BaseEvent, event_type: z.literal('QUIZ_EXPLAIN'), payload: z.object({ block_id: z.string(), selected_key: z.enum(['A','B','C','D']).optional() }) }),
  z.object({ ...BaseEvent, event_type: z.literal('HINT_CLICK'), payload: z.object({ block_id: z.string() }) }),
  z.object({ ...BaseEvent, event_type: z.literal('BLOCK_REPLAY'), payload: z.object({ block_id: z.string() }) }),
  z.object({ ...BaseEvent, event_type: z.literal('TEXT_SELECTION_ASK'), payload: z.object({ selected_text: z.string().min(1) }) }),
  z.object({ ...BaseEvent, event_type: z.literal('CHIP_QUESTION_CLICK'), payload: z.object({ chip_question: z.string().min(1) }) }),
  z.object({ ...BaseEvent, event_type: z.literal('CHECKPOINT_RETRY'), payload: z.object({}) }),
  z.object({ ...BaseEvent, event_type: z.literal('PACE_ADJUST'), payload: z.object({ pace_direction: z.enum(['SLOWER','FASTER']) }) }),
  z.object({ ...BaseEvent, event_type: z.literal('FEYNMAN_EXPLAIN'), payload: z.object({ user_message: z.string().min(1) }) }),
  z.object({ ...BaseEvent, event_type: z.literal('USER_INPUT'), payload: z.object({ user_message: z.string().min(1) }) }),
])
```

收益：`QUIZ_EXPLAIN` / `OPTION_CLICK` 不再依赖 `active_block_id` 猜题目；入参校验前置到 IPC 边界。

### 11.2 语音播放优先级与状态机成文（不变更代码，仅固化规则）`[待实现·文档化]`
* 优先级：临时语音（答疑/重听/提示/检查点提示） > 课程语音。
* 冻结条件：用户主动交互（`interruptForQuestion`）、检查点、开播倒计时、课程音频被临时语音抢占。
* 解冻条件：`resumeCourse`（按钮/倒计时结束）、`releaseCourse`（费曼点评完）、`stopAll`（切会话）。
* 不变式：
  1. 同一时刻只有一个音频在播；
  2. 课程队列只在 `courseFrozen=false` 且无临时语音时消费；
  3. 检查点期间不得自动续播课程；
  4. 任何 UI 提示条状态都必须能从队列状态推导（`canResumeCourse = courseFrozen && courseQueue.length > 0`）。
* 改进：把状态转移表补成显式单测用例（见 11.5 测试建议）。

### 11.3 变式题按需生成与轮次上限 `[已实现]`
* 答错不再自动生成变式题：`OPTION_CLICK` 只做判定、错题入库与记录 `quizToMistake`；答题页展示解析后提供「听老师讲讲这道题 / 来道同类题练练 / 下一题」。
* 学生点「来道同类题练练」→ 发 `VARIANT_REQUEST`；服务端定位原题并受 `MAX_VARIANT_ROUNDS = 3` 限制（`runtime.variantCounts` 按原题计数，原题与变式题共用），达上限返回 `variant_limit: true`。
* 前端：`requestVariant(blockId)` 按需请求，生成中显示「正在生成同类变式题…」（store `variantBusy`），返回变式题后插入当前题后并切过去；`limitReached[blockId]` 为真时隐藏按钮并提示先看解析去错题本。
* 持久化：`variantCounts`、变式题列表与关联关系随会话落库在 `learning_sessions.quiz_state_json`（每次作答/生成变式题后 `persistRuntimeQuiz`），`restoreRuntime` 时恢复，刷新/重启后仍受每题最多 3 道限制；变式题只属于会话，不再写入产物。

### 11.4 错题 `is_resolved` 判定 `[已实现]`
* 规则（已确认）：主流程答对变式题 → 原错题 `is_resolved=1`（`isResolved: correct ? 1 : mistake.isResolved`）；错题本重练答对 → `is_resolved=1`；再次答错不改回 0（只升不降，仅 `retry_count+1`）。
* 核对结论：`library.ts answerMistake` 与 `teaching.ts` 变式题分支现状均符合规则（`resolved = correct || row.isResolved === 1` 后写入 1/0），无需改代码；之前评审记录将其误记为不一致，已更正。
* 会话 `status='MASTERED'` 判定：仅当全部原始小测题都在 `resolvedQuiz` 中；变式题链路答对也计入其原始题；该状态不持久化到 `resolvedQuiz`（内存），重启后无法重新计算，建议从 `mistake_records` 或新增作答表恢复（见 11.5）。

### 11.5 数据持久化修正 `[待实现]`
1. **交互用户消息落库**：`handleInteraction` 落库 assistant 回复前，先把对应 user 文本写入 `chat_messages`（或新增 `chat:add-message` 通道），保证重载会话问答成对出现。
2. **卡片 JSON 单一数据源（已完成，见 11.21）**：以 `artifacts.blocks_json` 为唯一数据源；`learning_sessions.blocks_json` 已移除（新库不再建列，旧库保留列但不再读写）。
3. **删除产物联动**：删除产物时清理对应音频缓存目录（`userData/audio-cache/{artifactId}`），聊天消息的 `artifact_id` 置空（或保留文本）；页面打开失效产物提示不存在。
4. **作答状态持久化（建议）**：新增最简表或字段记录每题作答（`session_id`、`block_id`、`selected_key`、`is_correct`），用于恢复正确率与 `MASTERED` 状态、恢复变式题状态。
5. **接口上限**：`chat_messages` 每会话最多保留 N 条（建议 200）；`artifacts` 列表分页或最多展示 N 条；`listMistakes` 分页。
6. **索引**：`chat_messages(session_id, created_at)`、`mistake_records(session_id)`、`artifacts(updated_at)`。

### 11.6 时延指标与实现 `[已确认目标]`
* 删除「2 秒内渲染第一张知识梳理卡片」。
* 目标指标（以真实模型实测校准）：
  * 首张卡片渲染 ≤ 15 秒；流式响应首 token ≤ 5 秒（界面显示进度）；
  * 首批音频可播 ≤ 20 秒（在线音色），本地音色 ≤ 10 秒；
  * 答疑回复（含语音）≤ 10 秒：保持现有「文字等语音合成完成后一起出现」（第十轮既定要求），不改为文本先显示、语音异步追加。

### 11.7 日志与渲染安全加固 `[待实现]`
* 日志脱敏：模型错误响应体只保留状态码与错误类型，不写入请求头、Key、完整 prompt；日志按大小滚动（如 2MB×3）。
* 对话渲染：`marked` 输出建议经白名单净化（如 DOMPurify）或改为渲染 AST 文本节点，禁止原始 HTML；配合 CSP。
* 本地 TTS：限制单段文本长度（如 2000 字），超长分段；保持参数化调用。

### 11.8 内容校验边界 `[已实现·文档化]`
* Zod 已保证：四选项、选项 key 为 A/B/C/D、`correct_answer` 为枚举值、数组长度与卡片类型。
* 不保证：控纲、计算正确性、选项 key 不重复（4 个选项 key 可出现重复，属结构漏洞，`[待实现]` 在 parse 后补 `new Set(options.map(o=>o.key)).size===4` 校验）。
* 「用 Python 校验计算」不纳入 V1.0，改为 Prompt 自检要求。

### 11.9 「太快了 / 太简单」生效 `[已实现，方案 A]`
* `prompt.ts` 新增 `paceRule(pace)`：`SLOWER` 追加「把步骤拆得更细，多举一个生活例子，关键结论重复一遍」；`FASTER` 追加「精简基础铺垫，直接讲重点、难点与易错点」；`NORMAL` 不追加。
* 注入范围：`buildCheckpointRetryMessages`（检查点重讲）、`buildQuizExplainMessages`（听老师讲讲）、`buildQuizReplayMessages`（小测重听）；`teaching.ts` 调用时传入 `runtime.pace`。
* 已预生成的课程讲稿不回溯；`runtime.pace` 仅内存保存，重载会话后恢复 `NORMAL`。

### 11.10 清理与修复 `[待实现]`
* 移除未使用依赖（已完成）：已从 `package.json` 移除 `partial-json`、`react-idle-timer`、`react-katex`、`katex`，删除 `MathText.tsx`、`types/react-katex.d.ts` 与 `index.css` 中的 `.katex` 样式；`partial-json` 仅作为 Pi SDK 的传递依赖保留在 `node_modules`。
* 修复 `lesson:stream-end` 重复发送：只在全部流程结束后发送一次（其余段非空时删除函数末尾的同步发送，或改为统一的完成路径）。
* 修复答题提交失败无法重答：`submitOption` 在 `sendInteraction` 失败时回滚 `answers[blockId]` 与 `quizBusy`。
* 修复「错题本重练答错会把已掌握改回待巩固」：`answerMistake` 保持 `isResolved` 单调递增（`resolved ? 1 : row.isResolved`）。
* 统一判定归属：由主进程判定对错并返回，前端不用本地答案先行渲染对错（或明确本地先行、失败回滚）。
* `accuracy` 重启丢失：随 11.5 作答持久化一并解决。

### 11.11 播放跟随滚动 `[已实现，默认关闭]`
* `StudyPage` 在右侧面板标题栏增加「跟随滚动」开关（`followPlayback`），开关记入 localStorage `study.followPlayback`（`'1'` 开 / 其它关），默认关闭；答题页不显示。
* 开启后监听 `activeBlockId` / `activeSection`：在卡片面板内查找 `[data-block-id="<当前卡片>"] [data-section="<当前区块>"]`，念白段退化为 `[data-narration-section="<section>"]`（`NarrationLine` 新增 `section` 属性输出该 data 属性），找到后 `scrollIntoView({ behavior:'smooth', block:'center' })`。
* 仅影响视觉滚动，不改变播放队列与高亮判定。

### 11.12 Pi Agent 与 Agent WebSocket 改造 `[已实现]`
* 模型调用：`src/main/agent/client.ts` 内部改为 Pi Agent SDK（`import('@earendil-works/pi-coding-agent')` 动态导入 ESM）；每次调用新建 `ModelRuntime` + 内存 `SessionManager` + `SettingsManager.inMemory({ compaction:false, retry:false })` + `DefaultResourceLoader`（加载项目技能 textbook-tutor-and-quiz，技能注入见 8.1） + `noTools:'all'`；设置里的 baseUrl 经 `resolveProviderBaseUrl` 规整（去 `/chat/completions`，缺版本号补 `/v1`），以 `ai-tutor` 自定义 provider（`api:'openai-completions'`）挂载模型；流式取 `message_update → assistantMessageEvent.type==='text_delta'`；超时 / 打断通过 `session.abort()`；错误按消息归一到现有错误码，新增 `INTERRUPTED`；部分兼容接口缺 `finish_reason` 但正文完整时按正文处理。
* 测试连通性：`services/llm.ts` 改为走 `completeText`（15s 超时，最小问候）。
* 传输：`src/main/agent/wsServer.ts` 在 `main/index.ts` 启动/退出时启停；`lesson.ts` / `teaching.ts` 的 `sender` 参数改为 `AgentSender`（`send(channel, payload, sessionId)`）；main/ipc、preload、shared `IpcInvoke` / `IpcEvent` / `TutorBridgeApi` 删除 Agent 相关通道；renderer 新增 `agentSocket` 并在 `App.tsx` 订阅全部 WS 事件。
* 流式输出：课程生成与答疑/讲题均广播 `lesson:text-delta`；前端暂未渲染原始增量（仅作为协议输出，供后续流式展示与语音模式使用）。
* human-in-loop：检查点通过 `lesson:checkpoint → human:request → human:response → human:result` 闭环；`retryCheckpoint` 不再发 `CHECKPOINT_RETRY` 事件，而是回 `human:response(RETRY)` 由服务端复用重讲流程；`continueAfterCheckpoint` 回复 `CONTINUE` 后继续费曼/续播。
* 打断：`interrupt` 取消会话进行中的模型请求（`INTERRUPTED`），新提问覆盖旧回答时自动触发；不取消挂起的检查点提问。
* 语音预留：协议常量 `AgentVoiceMessage`（`voice:start` / `voice:end`）与二进制帧预留；当前收到二进制帧回错误响应。

---

### 11.13 界面组件化与统一浅色风格（WorkBuddy 风格） `[已实现]`
* **主题机制**：`index.css` 只保留单一浅色主题 `:root` 变量（白底 #ffffff、前景 #1f1f1f、细边框 #ebebeb、近黑主按钮 #1a1a1a、绿色开关 #22c55e、浅灰侧栏 #f7f7f7、圆角 10/14/18px），删除三套皮肤（family / personal / apple）、data-edu-mode 选择器、旧液态玻璃兼容类与 `.app-backdrop` / `.canvas-bg`；`tailwind.config.js` 提供 `sidebar` 色与圆角令牌（`xl/2xl` 读 CSS 变量），删除 `personal:` / `family:` 变体插件。
* **组件底座**：`components/ui/` 全部重写为统一浅色 shadcn 风格（button / card / badge / dialog / input / textarea / label / select / switch / slider / separator / tooltip），并新增 checkbox、dropdown-menu、popover（Radix 依赖 `@radix-ui/react-checkbox`、`@radix-ui/react-dropdown-menu`、`@radix-ui/react-popover`）；三套皮肤配置（`lib/skins.ts`、`stores/useEduMode.ts`）、`ModePicker`、`SkinPicker` 与整个 `components/liquid-glass/` 目录已删除，`@ui-sdk/core`、`@ui-sdk/react` 依赖已卸载。所有页面与设置面板只使用 `components/ui/*` 与 `lucide-react` 图标。
* **布局重构**：删除原顶部导航栏，改为全局左侧栏 `components/layout/AppSidebar.tsx`（240px、浅灰底、右侧细边框）：产品名、导航（新建会话 / 同步学习 / 产物 / 错题本）、最近会话列表（原 StudyPage 左侧会话栏迁入，保留批量删除与删除确认）、底部账户入口（Popover 显示当前账号 + 设置 / 退出登录）。`App.tsx` 维护 `sidebarOpen`（localStorage `app.sidebarCollapsed`），各页面标题栏左上角提供收起/展开按钮（`PanelLeft` 图标）；收起后内容区占满剩余宽度。
* **默认会话页**：`StudyPage` 在无会话、无消息且未生成时渲染居中引导页（参考 WorkBuddy）：大标题「AI 同步教辅伴学，我帮你」、一行示例章节胶囊、右侧机器人吉祥物（`components/layout/Mascot.tsx`，纯色扁平 SVG）、大号圆角输入框（`ChatComposer variant="hero"`，左下角「+」调用从产物添加文档，右下角模型选择与圆形发送按钮，隐藏底部提示文案）、下方纵向示例建议胶囊（带 ArrowUpRight，点击走 `handleQuickStart`）、底部「内容由 AI 生成，请核实重要信息」；该状态下顶部仅保留左侧栏收起按钮与设置按钮。进入对话后恢复会话标题栏 + 底部固定输入框布局。
* **对话与产物**：`ChatMessage` 用户为靠右浅灰气泡（#f5f5f5），AI 回复为无头像、无气泡正文（提示条状态由 `ChatTyping` 显示三点 + 文案）；`ChatTrace` 为浅灰卡片 + 黑色进度条；`ChatModelMenu` 改为 Popover（模型列表 + 思考强度 Select + 上下文压缩 Switch）；头像、品牌图标与「Demo」徽标按需求删除。
* **分栏宽度拖动**：`ArtifactsPage` 产物列表宽度可拖动（220~460，默认 300，localStorage `artifacts.listWidth`）；`LessonPreview` 内课程目录宽度可拖动（140~360，默认 188，localStorage `lesson.navWidth`），拖动条为 5px 命中区 + 1px 视觉细线；学习页右侧产物面板保留原 `study.artifactWidth` 拖动。
* **设置弹窗**：`SettingsModal` 改为 shadcn Dialog（最大 900×620），左栏 220px 灰底含「搜索设置项」过滤框与分组导航（设置：大模型 / 语音 / 账户管理；功能：Agent / 工具 / Skill 配置 / MCP 配置），右侧白色滚动区以圆角 14px 卡片承载各面板；语音保存按钮移入语音卡片；`ModelPanel` 改为列表卡片 + 表单卡片；`ToolsPanel` / `SkillsPanel` / `McpPanel` / `AgentPanel` 统一为卡片 + 细分割行 + 绿色 Switch。
* **资料库合并**：侧栏导航把原「产物」「错题本」合并为一个「资料库」入口（`AppView = 'study' | 'library'`）；新增 `pages/LibraryPage.tsx`，页头为左侧栏收起按钮 + 标题「资料库」，下方二级页签「产物 / 错题本」（`role="tablist"`，激活项浅灰底）切换 `ArtifactsPage` 与 `MistakeBookPage`（两页去掉各自的页面标题行与左栏收起按钮，外层改为 `div` 以复用资料库页头）。
* **产物页与错题本布局**：两页均改为「左侧浅灰二级侧栏（`#fafafa`，标题行 + 轻量导航/列表项）+ 右侧白色内容区（顶部标题行：左栏收起按钮 + 标题 + 右侧操作/条数）」；`ArtifactsPage` 左栏条目为 `ListItem`（绿色 Package 图标 + 标题 + 卡片数与时间），右侧标题行保留黑底主按钮「去上课」；`MistakeBookPage` 左栏为「错题记录 / 学习记录」分类切换（含条数），右侧为无卡片的平铺表格列表（列头 + 细线分隔行，错题行的解析/注意块占满整行宽度），重练弹窗不变。
* **讲义与错题**：`components/textbook/*` 去旧皮肤类，卡片统一 `rounded-[14px] border-[#ececec] bg-white`，去重投影/半透/渐变与标题装饰竖条；`QuizOptionButton` 使用中性描边与绿/红浅底状态色；`MistakeBookPage` / `ArtifactsPage` 弹窗改 shadcn Dialog，错题重练与删除确认保留原逻辑。
* **滚动与光标**：`html, body, #root` 保持 `height:100%; overflow:hidden`（滚动只发生在内部容器）；弹窗最外层不滚动；输入框与文本域 `caret-color: currentColor`；保留 `.typing-dot` 动效与 `prefers-reduced-motion` 降级。

### 11.14 普通对话与开课意图识别 `[已实现]`
* 移除前端写死逻辑：`StudyPage.handleSend` 不再 `if (!sessionId) startLesson(value)`；改为空会话或纯聊天会话（store `chatOnly`）发 `conversation:send`（`sendConversation`）。
* 服务端 `services/conversation.ts`：`judgeConversation(history, message, signal)` 用一次 Pi Agent 调用返回 `LESSON` 或 `CHAT + reply`（`buildConversationMessages`）；解析失败抛 `PARSE_ERROR`。
* WS `wsServer.ts` 路由：`LESSON` → `startLesson(message, sender, signal, session_id?)`（传入已有纯聊天会话 ID 时复用会话：保留历史消息、更新章节/状态/产物关联；新建时为普通开课）；`CHAT` → 无会话则 `createChatSession(message)`（纯聊天会话，`artifact_id=''`，chapter 暂存首条消息供列表展示），`appendChatMessage` 写入 user 与 assistant 消息，回复 `{ intent:'CHAT', sessionId, reply }`。
* 前端 store：新增 `chatOnly`（纯聊天会话标记，加载会话时由 `artifactId 为空且 blocks 为空` 判定）、`chatThinking`（正在思考）与 `sendConversation`；收到 `LESSON` 时进入原课程生成状态并保留已有聊天消息，收到 `CHAT` 时追加老师回复。
* 防误触：普通对话错误不设 `errorCode`，界面不显示课程「重试」按钮；`retryError` 只在 `errorCode` 存在时重新开课。

### 11.15 开课前学情摸底与应试适配 `[已实现]`
* 新技能：`diagnostic-assessment/SKILL.md`（name `diagnostic-assessment`）：定义摸底三件事（熟悉程度/想学什么/考试要求）、摸底原则（一次最多 3 问、最多追问一次、提供「直接开始」跳过出口）与应试适配原则；已加入 `client.ts` 的 `additionalSkillPaths`。
* `services/conversation.ts`：新增 `runDiagnosticTurn(topic, history, round, signal)`（`completeText(..., { skills: ['diagnostic-assessment'] })`，用 `DiagnosticTurnSchema` 解析 `ready/reply/profile`，失败抛 `PARSE_ERROR`），以及待摸底会话状态 `get/set/clearPendingDiagnostic(sessionId)`，读写 `learning_sessions.diagnostic_json`（`{topic, rounds}`），刷新/重启/切会话后仍可继续摸底。
* `wsServer.ts` 的 `conversation:send` 路由改为：优先处理待摸底会话（学生当前消息视为摸底回答）：`ready=false` 时保存追加轮次并把问题作为 `CHAT` 回复；`ready=true` 时清待摸底状态、写入确认语并以 `profile` 调用 `startLesson(pending.topic, ..., sessionId, profile)` 返回 `LESSON`。非待摸底时先 `judgeConversation`：`LESSON` 则新建/复用纯聊天会话，追加用户消息后调用 `runDiagnosticTurn(round=0)`：`ready=true` 则直接开课，否则设置待摸底并回复问题。`ConversationReply` 的 `LESSON` 分支新增可选 `reply`（确认语）与 `chapter`（实际章节主题，避免用学生对摸底问题的回答覆盖标题）。
* `lesson.ts`：`startLesson(..., existingSessionId?, profile?)`，`profile` 透传到 `buildOutlineMessages(chapter, profile)` 与各模块的 `buildModuleMessages`；复用已有会话时不再重复插入用户消息（对话入口已写入）。
* 前端：`useLessonStore.sendConversation` 收到 `LESSON` 时先把可选 `reply` 追加为老师消息，`chapterInput` 取 `res.chapter`；`StudyPage.handleQuickStart` 示例胶囊改走 `sendConversation`（同样先摸底）。
* 限制：摸底状态落库在 `learning_sessions.diagnostic_json`（随会话删除，刷新/重启/切会话后可继续）；`retryError` 的重新生成直接 `startLesson` 不重复摸底。

### 11.16 页面刷新状态恢复 `[已实现]`
* 当前会话记忆：store 用 localStorage `study.activeSessionId` 记录当前会话（`rememberSession`），新会话时清除；`StudyPage` 挂载时调用 `restoreActiveSession()` 刷新列表并重新 `loadSession` 上次会话（会话已删除则清除记录）。
* 服务端进行中状态：新增 `services/sessionActivity.ts`（`markGenerating/clearGenerating`、`inc/decPendingInteraction`、`inc/decPendingConversation`）；`lesson.ts` 在开始生成时标记、`lesson:stream-end` 或错误时清除；`wsServer.ts` 在交互、对话、检查点重讲（RETRY）前后计数。
* 状态查询与同步：新增 WS `session:state` 请求返回 `{ streaming, pendingInteractions, pendingConversations, pendingDiagnostic }`，`loadSession` 拿到后恢复 `streaming`/`interactionStage`/`chatThinking`/`chatOnly`；各流程在回复后广播 `session:updated`，`onSessionUpdated` 对正在等待回复的页面从数据库重载消息并清除加载态（正常请求页面因已本地应用结果，只刷新会话列表，避免重复）。
* 用户发言持久化：`UserEventSchema` 新增可选 `user_text`，前端 `sendEvent` 附带即时展示文案；`wsServer` 处理交互请求时写入 `chat_messages`（user）；检查点「听懂了，继续」「没听懂，再讲讲」也在 `handleCheckpoint` 写入；重载会话后问答成对。
* 断连宽限：`wsServer` 在所有连接断开时不再立即取消，改为 `DISCONNECT_GRACE_MS = 10000` 宽限计时（有新连接即取消），避免刷新页面瞬断导致正在生成的课程/待回答请求被 abort；应用退出时仍立即清理。
* 切换会话不中断后台生成：`loadSession` / `newSession` 不再发 `interrupt`（只停本地播放）；WS 事件按信封 `session_id` 过滤，只应用到当前打开的会话（`App.tsx` 的 `forCurrentSession`）；切回仍在生成的会话时由 `session:state` 恢复 `streaming` 并补拉一次最新卡片/逐字稿，后续事件继续追加。
* 答题进度与检查点恢复：`getSession` 返回落库的 `variants` / `answers` / `limit_reached` / `quiz_queue` / `quiz_index` / `quiz_finished` / `checkpoint_block_id`，`loadSession` 直接写入 store；答题页 UI 进度在进入答题页、下一题、生成变式题时经 `sessions:save-quiz-ui` 落库。若 `session:state` 返回 `checkpoint_block_id` 且当前没有检查点，前端重新 notify `lesson:checkpoint`，服务端重新下发 `human:request` 恢复检查点横幅。
* 限制：从空会话发起且尚未收到回复的新对话/新开课请求（拿不到 sessionId 前）刷新后无法恢复；节奏偏好仍只在内存。

### 11.17 统一题目创建规范（quiz-authoring 技能）与学生要题 `[已实现]`
* 新增 Pi 技能 `quiz-authoring/SKILL.md`：统一规定所有题目（同步小测、变式题、补充练习）的创建方法（卡片结构、四选项唯一答案、难度循环、严格控纲、题量上限 5、不得照抄已有题目），并写明「何时出题」（学生要题/考考我 → 按规范出题；普通提问/追问 → 正常答疑，不硬出题），由 Agent 按技能自行判断；代码不再有意图枚举、`PRACTICE/ANSWER` 分支或单独的出题 Prompt。
* `client.ts` 支持一次注入多个技能（`skills?: string[]`，从 Pi 加载到的技能对象拼 `<skill>` 块）；`quiz-authoring` 目录加入 `additionalSkillPaths`。
* `teaching.ts` 的 `USER_INPUT`：加载 `quiz-authoring` 技能，解析统一输出 `{ reply, questions? }`；`questions` 非空时规范化卡片（`block_id` 重写为 `x-` 开头、`voice_script` 置空、最多 5 张），写入 `runtime.blocks` 并经 `appendBlocksToArtifact` 追加到当前产物 `artifacts.blocks_json`，逐张广播 `lesson:block-ready`，返回 `practice_block_ids`；为空则按普通答疑回复。变式题生成同样改为加载 `quiz-authoring` 技能。
* 前端 `applyInteractionResult` 收到 `practice_block_ids` 后调用 `enterQuiz(第一个新题 ID)` 自动打开答题页定位到新题；答题队列按非 `v-` 前缀的 `INTERACTIVE_QUIZ` 合并；`QuizEntryCard` 计数改为「共 N 题」。
* `appendVariantToArtifact` 泛化为 `appendBlocksToArtifact(runtime, blocks)`；删除 `buildPracticeQuizMessages`、`generatePracticeQuizzes` 与意图枚举分支。
* 限制：补充练习不进入 `narration`（无预生成音频）；`restoreRuntime` 会把所有 `INTERACTIVE_QUIZ`（含补充练习）计入 `quizTotal`，重启后会话通关判定会要求这些题也答对。

### 11.18 产物去学习绑定新会话与 AI 回复换通俗讲法 `[已实现]`
* **事件契约**：`event.schema.ts` 新增 `SIMPLIFY_REPLY` 事件与 `payload.target_reply`（被点击重讲的 AI 回复原文）；`wsServer` 的 `teaching:handle-event` 路由无需改动，前端随请求带 `user_text: '没听懂，换个更通俗的方式讲讲'` 写入会话记录。
* **后端重讲**：`prompt.ts` 新增 `buildSimplerReplyMessages(chapter, contextText, previousReply, pace)`；`teaching.ts` 新增 `SIMPLIFY_REPLY` 分支，读取 `target_reply` 与当前卡片上下文调用模型生成更通俗的 `{ text, voice_script:"" }`（直白结论 + 分两步 + 生活化例子，150 字内，遵循当前节奏偏好），通过 `sendReplyAudio` 以临时通道合成语音并推 `lesson:audio-ready`（沿用既有 `interactionStage` 两段与音频队列播放逻辑），返回 `EXPLANATION` 由 `handleInteraction` 写入聊天。
* **前端展示与发送**：`ChatMessage` 在 `role === 'assistant'` 且 `canSimplify`（由 `StudyPage` 用 `Boolean(sessionId && artifactId)` 计算）时，在气泡下方渲染操作按钮；按用户要求默认隐藏，仅在鼠标悬停该条消息的 `.group` 时显示（`opacity-0 group-hover:opacity-100 group-focus-within:opacity-100`，仅悬停的那条可见，保留时间戳行高避免跳动）；点击后 `useLessonStore.simplifyReply(replyText)` 调 `sendEvent`，自动在聊天区插入用户发言与老师占位并接收重讲回复；进行中禁用按钮防连点；未绑定产物 id 的普通聊天会话不显示。
* **产物去学习**：新增 invoke 通道 `sessions:create-from-artifact`（shared `IpcInvoke`、preload、main ipc 同步）；`library.createSessionFromArtifact(artifactId)` 创建新 `learning_sessions` 行，设置 `artifactId = artifact.id`、`chapter = artifact.title`（不复制卡片，卡片/念白按 id 读产物），返回 `{ sessionId }`；`ArtifactsPage` 产物详情 `PanelHeader` 标题旁的「去上课」下拉入口选「新的对话」时调用该接口、`useLessonStore.loadSession(sessionId)` 并切到学习页，失败时在标题下提示错误（原「去学习」独立图标按钮已由 11.20 的「去上课」下拉替代）。
* **语音与数据一致性**：新会话 `runtime.artifactId` 指向原产物，`replayBlock` / `sendBlockAudio` 继续读取产物 `narration_json` 与预生成音频缓存（无缓存时按现有逻辑即时合成并写回），`ChatComposer` 提问与重听走现有 `audioQueue` 临时/课程队列；`restoreRuntime`（`teaching.ts`）优先读取绑定产物的 `blocks_json`，保证多个会话共用同一产物时卡片与变式/补充题一致；`getSession` 仍以产物卡片和念白为数据源。

### 11.19 新会话从产物中添加文档与 Agent 查看 `[已实现]`
* **IPC 契约**：`shared/schemas/ipc.ts` 中 `TutorBridgeApi.attachArtifactToSession(artifactId, sessionId: string | null)` 返回 `{ success, sessionId }`；`AttachArtifactInputSchema.sessionId` 允许 `null`（新会话尚无会话记录）；`ipc/index.ts` 的 `artifacts:attach-to-session` 返回 `{ success: true, sessionId }`。
* **主进程**：`library.attachArtifactToSession(sessionId, artifactId)` 先校验产物归属当前账户；`sessionId` 为空时调用 `createChatSession(artifact.title || '新会话')` 创建会话（`artifact_id=''`、`blocks_json='[]'`、`chapter` 取产物标题前 60 字），再沿用原有关联逻辑：`linkArtifactToSession`（`session_artifacts` 幂等写入）、会话无默认产物时把 `artifact_id` 设为该产物（不写卡片副本），否则只更新 `updated_at`；首次关联写入一条 `kind='artifact'` 消息（内容为产物标题）；返回 `{ sessionId }`。
* **前端 store**：`useLessonStore.attachArtifactToSession(artifactId)` 把当前 `sessionId`（可为 `null`）传给 IPC，用返回的 `sessionId` 拉取会话详情与消息；新会话或纯聊天会话首次加入产物时一次性写入 `sessionId`、`chapterInput`、`sessionArtifacts`、`messages`、`artifactId`、`blocks`、`narration`、`activeBlockId`（首张卡片）、`openArtifactId`（打开右侧预览）、`chatOnly: false`、`mastered`，并 `rememberSession(sessionId)` 以便刷新后恢复；已有产物会话的追加逻辑不变。
* **界面入口**：`StudyPage` 标题栏「+」按钮不再要求已有 `sessionId`（新会话悬停提示「从产物中添加文档」）；空会话页新增「从产物中添加文档」按钮；弹窗标题改为「从产物中添加文档」，新会话时说明会新建一条会话。产物页不再提供单独「+」按钮，改为 11.20 的「去上课」下拉。
* **Agent 查看（沿用已有逻辑）**：新会话添加产物后 `chatOnly=false` 且 `artifactId` 非空，学习页输入走 `USER_INPUT` 交互；`restoreRuntime` 按会话 `artifact_id` 读取产物卡片构建运行时，`artifactContext(runtime)` 通过 `listSessionArtifacts(runtime.sessionId)` 汇总会话关联的全部产物卡片内容，注入 `buildUserInputMessages`（答疑）与 `buildSimplerReplyMessages`（换通俗讲法），未新增任何 Agent 侧分支。

### 11.20 产物页「去上课」下拉（新对话 / 选择已有对话） `[已实现]`
* **界面**：`ArtifactsPage` 产物详情标题旁移除原「去学习」图标按钮与「从产物中添加文档（+）」图标按钮，改为 `DropdownMenu` 触发的「去上课」下拉按钮（`GraduationCap` + 文案「去上课」+ `ChevronDown`，`aria-label`/`title` 为「去上课」，创建/关联中显示 `Loader2` 加载态）。
* **菜单内容**：第一组「去上课」下为「新的对话」项（`Plus` 图标），点击调用 `goStudyInNewSession`：`createSessionFromArtifact` → `loadSession` → `sendUserInput(产物标题)` → 切到学习页（沿用原「去学习」逻辑）；分隔线后「已有对话」组在每次展开菜单时调用 `listSessions()` 刷新，最多显示最近 10 条（超过时标题显示「已有对话（最近 10 条）」），每项显示会话标题（有 `subject` 时为 `subject chapter`）与 `updated_at`（`formatDateTime`）；加载中/无对话时给出对应提示文本。选择某条已有对话调用 `goStudyInExistingSession`：`window.tutorApi.attachArtifactToSession(artifactId, sessionId)` → `loadSession(sessionId)` → `useLessonStore.getState().openArtifact(artifactId)`（让右侧预览定位到这份产物，若它已是该会话的默认产物则直接进入可互动视图）→ 切到学习页；失败在标题下方显示 `studyError`。
* **与 Agent 查看的关系**：复用 `artifacts:attach-to-session` 的关联逻辑（`session_artifacts` / `artifact_id` / 产物消息），Agent 答疑与换通俗讲法通过 `artifactContext(runtime)` 同样可看到新加入的产物内容。

### 11.21 会话与产物只保留绑定关系（移除会话卡片副本） `[已实现]`
* **数据模型**：会话只保存绑定的产物 id（`learning_sessions.artifact_id` + `session_artifacts`），不复制卡片与念白；卡片/念白一律按 id 查 `artifacts`。`database/schema.ts` 与 `database/index.ts` 建表语句移除 `learning_sessions.blocks_json` 列（旧库保留该列但不再读写）。
* **停止复制与双写**：`library.createSessionFromArtifact`、`library.attachArtifactToSession`、`lesson.startLesson`（既有会话复用与新会话插入）不再写入 `blocksJson`；`lesson.runLessonGeneration` 逐卡生成与 `teaching.appendBlocksToArtifact`（补充练习追加）只更新 `artifacts.blocks_json`，会话侧仅刷新 `updated_at`。
* **按 id 查询与删除后查不到**：`library.getSession` 的 `blocks` 仅在默认产物存在时取 `parseBlocks(artifact.blocksJson)`，否则为空数组（不再回退 `row.blocksJson`）；`teaching.restoreRuntime` 同样只在产物存在时载入卡片，且 `runtime.artifactId` 仅在产物存在时赋值（否则为空串），`artifactContext` 中查不到产物即无卡片上下文。`library.deleteArtifacts` 删除产物时清理 `session_artifacts`、把绑定会话的 `artifact_id` 置空并刷新 `updated_at`，同时通过 `lessonState.deleteRuntime(sessionId)` 清除这些会话的内存运行时，后续交互按数据库恢复到无卡片状态。
* **前端联动**：`ArtifactsPage` 删除单个/批量产物后若当前学习会话绑定过被删产物（`artifactId` 或 `sessionArtifacts` 命中），调用 `useLessonStore.loadSession(sessionId)` 重新载入，使会话区卡片、产物入口与右侧预览按查询结果消失（产物入口列表为空时不显示）。

### 11.22 新会话首条消息立即落库并刷新会话列表 `[已实现]`
* **问题**：新会话发送首条消息后，会话记录要等 `judgeConversation` 意图判定（以及摸底/回复）完成后才 `createChatSession`，左侧「学习记录」列表在等待回复期间看不到这条新会话。
* **主进程提前落库**：`wsServer.ts` 的 `conversationSend` 在 `assertSessionOwned` 之后、意图判定之前，若 `session_id` 为空立即 `createChatSession(input.message)` 并 `appendChatMessage(sid, 'user', input.message)`；该会话纳入 `pendingConversations`（`trackedSessionId = sid`），刷新页面后 `session:state` 可恢复「正在思考」。随后广播新事件 `AgentServerEvent.sessionCreated`（`session:created`，`session_id = sid`）。后续 LESSON / CHAT 分支复用同一个 `sid`，不再重复建会话或写用户消息；`judgeConversation` 的 `history` 仍为新会话的空历史。
* **渲染进程即时切换**：`App.tsx` 注册 `session:created` → `useLessonStore.onSessionCreated`：仅当 `state.sessionId` 为空（仍停留在新会话页）时 `rememberSession(sid)`、`set({ sessionId: sid, chatOnly: true })` 并 `loadSessions()`，左侧列表立即按 `updated_at` 倒序出现并高亮这条新会话（标题为首条消息）；回复返回后仍按原逻辑更新（LESSON 切到课程态并清 `chatOnly`，CHAT 保持 `chatOnly`）。
### 11.23 AI 思考过程渲染（步骤 / 技能调用 / 思考内容，默认收起并随消息落库） `[已实现]`
* **数据模型**：`shared/schemas/agent.schema.ts` 新增 `TraceItemSchema`（`step` 步骤 / `skill` 技能调用 `{name,label}` / `thinking` 思考文本）与 `ChatTracePayloadSchema`（`session_id`、`items`、`duration_ms`、`running`），`AgentServerEvent` 新增 `chatTrace: 'chat:trace'`。`shared/schemas/ipc.ts` 的 `ChatMessageDTO` 增加可选 `trace` 与 `trace_ms`；`chat_messages` 表新增 `trace_json`（JSON 数组）与 `trace_ms` 列（`database/schema.ts` 建表 + `database/index.ts` `ensureColumn` 旧库补列）。
* **采集（主进程）**：`agent/client.ts` 的 `ChatOptions` 增加 `onThinking?: (delta) => void`，`runPiAgent` 订阅 Pi 会话事件 `assistantMessageEvent.type === 'thinking_delta'`（上游以 `reasoning/reasoning_content` 返回时 Pi 会转成该事件，不改变请求参数）。新增 `services/trace.ts` 的 `TraceRecorder`：`step(text)` / `skill(name,label)`（连续同名去重）/ `thinking(delta)`（合并进同一段思考文本，120ms 节流推送）即时通过 `onEmit(snapshot, running)` 广播快照，`snapshot()` 给出落库快照，`finish()` 幂等补发 `running=false` 最终快照并返回结果；`emitSkills(trace, skills)` 按 `SKILL_LABELS`（`diagnostic-assessment` 开课学情摸底、`textbook-tutor-and-quiz` 同步教辅内容生成、`quiz-authoring` 统一出题规范）记录注入的技能。
* **接线**：`wsServer.ts` 新增 `createTrace(sessionId)`（广播 `chat:trace` 信封，`session_id = sid`）。`conversationSend` 在新会话建立后创建 trace：`judgeConversation` / `runDiagnosticTurn` 透传 `onThinking`；阶段一/阶段二与普通对话分支在 `appendChatMessage(..., trace.snapshot())` 落库、`finish()` 后 `reply()`；判定开课且摸底完成时把 trace 交给 `startLesson(..., trace)`，由 `runLessonGeneration` 在结束/报错时 `finish()`（`traceHandedOff` 标记避免路由层提前收尾）。`lesson.ts` 在目录与各模块生成前记录步骤与技能并透传思考增量；`teaching.ts` 的 `handleInteraction` 接收 trace，`generateVariant` / `askLlm` / `USER_INPUT` 答疑透传思考增量并记录 `quiz-authoring` 技能，回复消息落库时带上 trace 快照；`wsServer.ts` 的 `interaction` 与 `handleCheckpoint`（RETRY）创建 trace 并在返回前 `finish()`。
* **渲染（渲染进程）**：`App.tsx` 订阅 `chat:trace` → `useLessonStore.onChatTrace`（`session_id` 必须等于当前会话），维护 `chatTrace: { items, durationMs, running } | null`；`sendConversation` / `sendEvent` 开始时清空，普通对话与交互回复到达时把实时 trace 挂到生成的 AI 消息上（`trace` / `traceMs`）并清空实时态；课程生成 `new_artifact` 场景实时态延续到 `onStreamEnd` / `onLessonError` 清空。`loadSession` / `onSessionUpdated` / `attachArtifactToSession` 从 DTO 的 `trace` / `trace_ms` 还原到消息。新增 `components/chat/ChatTrace.tsx`：标题按钮（`aria-expanded`）显示「正在思考… · N 步」或「思考过程 · 共用时 X 秒 · N 步」，`useState(false)` 默认收起，展开后按顺序渲染步骤（ListChecks 图标）、技能调用（BookOpen 图标 + 中文名 + 技能目录名）、思考文本（Brain 图标，`max-h-48` 可滚动、`whitespace-pre-wrap`）。`ChatMessage` 增加 `trace` / `traceMs` / `traceRunning` 并在 AI 气泡上方渲染；`StudyPage` 对等待中的占位消息（「我来看看…」）实时挂上 `chatTrace`，并在 `chatThinking || streaming` 时以 AI 头像行渲染实时 `ChatTrace`。

### 11.25 对话页 AI Elements 重构与消息操作 `[已实现]`
* **新增 shadcn/AI Elements 基础件**（`components/ui/`）：`message.tsx`（MessageGroup/Message/MessageAvatar/MessageContent/MessageHeader/MessageFooter）、`bubble.tsx`（BubbleGroup/Bubble/BubbleContent/BubbleReactions，shadcn 灰阶语义色变体 default/secondary/muted/outline/ghost/destructive）、`message-scroller.tsx`（封装 `@shadcn/react/message-scroller`：Provider/Root/Viewport/Content/Item/Button，自动贴底、上翻保持位置、回到最新圆形按钮）、`trace.tsx` + `collapsible.tsx`（Radix Collapsible，Trace/TraceLine/TraceIcon/TraceTitle/TraceDescription/TraceCollapsible*）、`input-group.tsx`（InputGroup/InputGroupAddon/InputGroupButton/InputGroupTextarea）、`attachment.tsx`（Attachment/AttachmentMedia/AttachmentContent/AttachmentTitle/AttachmentActions/AttachmentAction/AttachmentGroup）；`dropdown-menu.tsx` 新增 DropdownMenuRadioGroup/RadioItem/CheckboxItem，并改为 shadcn 默认灰阶样式；新增依赖 `@shadcn/react@0.3.1`、`@radix-ui/react-collapsible`。
* **对话组件重构**：`ChatTrace` 改用 Trace 折叠（保留进度条与 `data-testid="chat-trace-progress"`，折叠态也显示最近进度）；`ChatMessage` 改用 Message + Bubble + MessageFooter，用户为靠右 muted 气泡，AI 为无头像无气泡正文；底部操作按钮：复制（剪贴板 + 1.6 秒勾选态）、编辑（用户消息回填输入框并聚焦）、朗读、换通俗讲法（仅会话绑定产物时显示）、赞 / 踩（再次点击取消，localStorage `chat.feedback.<messageId>` 持久化）、重试（AI 回复重发其之前最近一条用户消息）；`ChatComposer` 改为 Prompt Input（InputGroup + block-start 附件标签 + block-end 上传文件/从产物添加文档按钮、提示/计数、模型与思考强度菜单、圆形发送键；文件选择最多 5 个、单个 ≤10MB，超限在输入区下方提示；保留自动增高、输入法回车保护与 500 字上限）；`ChatModelMenu` 改为两个原生 DropdownMenu（模型单选 + 上下文压缩 Switch；思考强度单选），移除 Popover；新增 `Suggestion` 组件用于默认会话页的示例胶囊与纵向建议列表。
* **Prompt Input 对齐文档**：`InputGroup` 采用 `rounded-2xl bg-input/50` + `focus-within:border-ring ring-[3px] ring-ring/30`；`InputGroupTextarea` 使用 `p-3`；`block-start` 放 `Attachment size="sm"` 附件标签（`AttachmentMedia/Content/Title/Actions/Action`）；`block-end` 左侧为 `InputGroupButton size="icon-sm" variant="outline" rounded-full` 的 `Plus` 上传按钮与从产物添加按钮，`ml-auto` 放在模型菜单根节点（两个 `InputGroupButton size="sm" variant="outline"` 菜单紧邻 `InputGroupButton type="submit" size="icon-sm" variant="default" rounded-full` 发送键）；提示文案与字数计数移到输入框下方一行；隐藏 file input 选择文件，最多 5 个/单个 ≤10MB；`Suggestion` 直接使用 `Button variant="outline" size="sm"` 原生样式；`ChatMessage` 底部操作栏使用 `MessageFooter` + `Button ghost icon-sm` + `Tooltip`。
* **AI Elements 列表覆盖范围**：对话区已按文档模式应用 Chat（MessageScroller）、Message（Message/Bubble/MessageFooter）、Model Selector（两个 DropdownMenuRadioGroup）、Prompt Input（InputGroup/Attachment/DropdownMenu）、Reasoning 与 Chain of Thought（Trace/TraceCollapsible）、Suggestion；列表中其余元素（Checkpoint/Confirmation/Context/File Tree/Inline Citation/Plan/Queue/Sources/Stack Trace/Subagent/Task/Terminal/Test Results/Tool）当前应用没有对应数据或功能（无工具审批、无 token 用量、无文件树/引用/子 Agent 等），按最小改动原则未引入假 UI。
* **StudyPage 对话区**：消息列表外包 `MessageScrollerProvider(autoScroll) + MessageScroller + Viewport + Content + Item`，移除旧的手写滚动/回到最新逻辑（`chatScrollRef`/`atBottomRef`/`showJumpToLatest`）；`handleSend(files)` 把附件以「`[附件]` + 文件名（大小）」追加在正文末尾后发送；`handleRetryReply` 重发最近用户消息，`handleEditMessage` 回填输入框；默认会话页示例改用 `Suggestion`；`StatusBanner` 改为灰阶语义色。保留全部既有能力：朗读、换通俗讲法、从产物添加文档、模型切换、思考强度、上下文压缩、检查点/费曼/错误提示条、产物消息条与右侧产物面板。
* **其他页面调整**：资料库删除顶部「产物 / 错题本」页签行与「资料库」标题行（`LibraryPage` 只负责在两个子页之间切换），仅保留左栏标题旁的 `ArrowLeftRight` 切换按钮；侧栏导航删除「同步学习」入口（`AppView = study | library`，保留 `study` 为默认视图）。

### 11.24 思考过程展示技能与产物生成进度 `[已实现]`
* **契约**：`shared/schemas/agent.schema.ts` 新增 `TraceProgressSchema { current, total }`；`TraceItemSchema` 的 `skill` 项增加可选 `progress`，并新增 `progress` 项（`{ kind:'progress', text, current, total }`，表示带进度的执行项）。旧库中已落库的 trace 无 `progress` 字段仍可解析。
* **记录器**：`services/trace.ts` 的 `TraceRecorder`：`skill(name,label)` 同一轮内同名技能只记一条；新增 `skillProgress(name, current, total)` 找到最近一次该技能条目并原地更新其 `progress`；新增 `progress(text, current, total)`，同名进度项只保留一条并原地更新（顺序为首次出现位置），数值不变时不重复推送；`snapshot()` 对技能 `progress` 做深拷贝避免快照被后续更新污染。
* **课程生成进度（`lesson.ts`）**：目录生成用 `progress('规划课程目录', 0, 1)` → 生成完成后 `1/1`；目录确定后按目录条目总数初始化 `skillProgress('textbook-tutor-and-quiz', 0, totalCards)`，每个模块开始 `progress('生成「模块名」模块', 0, items.length)`，每解析出一张卡片推入 `pushBlock` 后同时推进模块进度与技能总进度；讲稿汇总后用 `progress('预生成讲解音频', 0, narration.length)` 展示合成进度，`audioPrebuild.prebuildNarrationAudio` 新增可选 `onProgress(processed)` 回调（每处理完一段，成功或失败都回调；首批与后台剩余分别按 `startIndex` 折算），全部完成后置为 `narration.length / narration.length` 再 `finish()`。
* **展示（`ChatTrace.tsx`）**：运行中（`running` 且存在带进度的条目）在标题下方常驻展示最近一条进度：名称 + `当前/总数 · 百分比` + 细进度条（`data-testid="chat-trace-progress"`），折叠状态下也能看到进度前进；展开后：技能条目若有进度则下方显示进度条与 `当前/总数`，`progress` 条目显示旋转加载图标 + 名称 + 数量/百分比 + 进度条。最近进度优先取最新的 `progress` 项，否则取带 `progress` 的技能条（显示为「调用技能 中文名」）。

---

## 12. 测试与验证方式 `[已实现]`

* 类型检查：`npx tsc --noEmit`。
* 构建：`npm run build`。
* 桌面实机自动化：开发模式开启 CDP 端口 9222，通过 `chrome-devtools` MCP 连接验证界面交互与接口返回；关键流程（生成课程、检查点、答题、变式题、结果页点播、错题本、产物管理、设置）逐项验证。
* Agent WS 接口验证：用 `ws` 客户端连接 `ws://127.0.0.1:17321`，先收到 `hello`，发 `{ type:'ping', id, payload:{} }` 应收到 `{ type:'response', id, ok:true, result:{ pong:true } }`；页面日志 `logs/app.log` 应有「Agent WebSocket 服务已启动」「页面已连接 Agent 服务」。
* 日志：查看 `logs/app.log` 定位主进程错误。
* 建议补充（`[待实现]`）：音频队列状态机单测、事件 Schema 单测、错题判定单测。

---

## 13. 已知问题清单 `[已实现态]`

| 编号 | 问题 | 影响 | 处理 |
| :--- | :--- | :--- | :--- |
| K1 | `lesson:stream-end` 可能重复发送（首批后一次、全部完成后一次） | 前端重复拉产物详情、重复刷新会话列表；无致命影响 | 11.10 |
| K2 | 交互提问的用户消息未落库 | 重载会话只剩老师回复 | 已处理（11.16，随请求带 user_text 落库） |
| K3 | `learning_sessions.blocks_json` 与产物双写 | 数据冗余、可能不一致 | 已处理（11.21：移除会话副本，按产物 id 查询；产物删除后会话查不到产物） |
| K4 | 变式题无轮次上限、无出口 | 连续答错会无限循环 | 已处理（11.3，上限 3 道） |
| K5 | （评审误记）错题本重练答错会把 `is_resolved` 改回 0 | 核对代码后确认未发生，已掌握只升不降 | 已更正（11.4） |
| K6 | 答题提交失败后 `answers` 已写入，无法重答 | 该题卡死 | 11.10 |
| K7 | 答题对错前端本地判定一次、主进程再判一次 | 两处规则需同步维护 | 11.10 |
| K8 | `PACE_ADJUST` 只回固定话术，不影响后续讲解 | 按钮形同虚设 | 已处理（11.9，注入临时讲解 Prompt） |
| K9 | 自动滚动到当前播放区块未实现（原 PRD 有） | 讲长卡片时需手动滚动 | 已处理（11.11，跟随滚动开关默认关闭） |
| K10 | 节奏偏好仍依赖内存 runtime；已作答、变式题、变式轮次计数、正确率已落库 | 节奏偏好重载后回默认；其余已恢复 | 已处理（答题进度落库；节奏偏好暂不持久化） |
| K11 | 删除产物已清理会话引用与音频缓存；关联错题不随产物删除 | 错题本可能保留已删产物的题 | 已部分处理（音频缓存已清；错题保留为有意行为） |
| K12 | 已做日志脱敏与 5MB×3 滚动 | — | 已处理（11.7） |
| K13 | `marked` 结果未经净化直接 `dangerouslySetInnerHTML` | 提示词注入可能导致 XSS | 11.7 |
| K14 | 未使用依赖与死代码（`partial-json`、`react-idle-timer`、`react-katex`、`MathText.tsx`） | 包体积、误导 | 已处理（11.10，已清理） |
| K15 | `speechRate` 契约仍为 0.8~1.5 且界面固定 1.0 | 文档/契约与界面不一致 | 明确为固定值或改契约 |
| K16 | 数据无上限/无分页（聊天消息、错题、产物、音频缓存） | 长期使用体积增长 | 11.5 |
| K17 | Agent WS 单实例绑定 17321；页面断线重连后不补发断开期间的事件，也不恢复进行中的请求回包（检查点已可通过落库恢复） | 并行多开实例会 EADDRINUSE（已写日志）；重连后需重新操作 | 用 `AI_TUTOR_WS_PORT` 错端口；后续可按需做事件重放 |
| K18 | Pi Agent 每次模型调用新建 `ModelRuntime` 与内存会话（不缓存） | 每次调用多一点初始化开销（相对模型耗时很小） | 暂不优化，需要时按配置缓存 runtime |
| K19 | 纯聊天会话的标题暂存在 `learning_sessions.chapter`（首条消息截断 60 字） | 后续开课时该列会被章节覆盖，聊天历史仍保留在 `chat_messages` | 可接受；后续可加独立标题列 |

## 13. 登录、鉴权与账户数据隔离 `[已实现]`

* **数据库**：新增 `accounts` 表（`id / username UNIQUE / password_salt / password_hash / created_at`）；`app_settings` 新增 `current_account_id`（本地记住登录态）；`learning_sessions` / `artifacts` / `mistake_records` 新增 `owner_id`（按账户隔离）。
* **认证服务** `src/main/services/auth.ts`：`ensureDefaultAccount()` 首次启动创建 `root` / `123456` 并把 `owner_id=''` 的历史数据回填给 root；密码用随机盐 + `scryptSync` 哈希存储；`login/logout/getCurrentAccount/requireAccountId`；每次登录轮换内存中的 `wsToken`，`verifyWsToken(token)` 校验 WS 连接与消息；`createAccount/deleteAccount`（root 与当前登录账号禁止删除，删号时清理其会话、聊天、会话-产物关联、产物（含音频缓存）与错题本）。
* **IPC 鉴权**：`src/main/ipc/index.ts` 的 `handle()` 包装统一先 `requireAccountId()`，仅 `auth:current` / `auth:login` / `auth:logout` 为公开通道；新增账户管理通道与 `sessions:save-quiz-ui`。
* **WS 鉴权**：`wsServer.ts` 连接时校验 URL 上的 `token`，失败直接关闭；每条消息再校验一次；退出登录调用 `disconnectAllClients()`；涉及 `session_id` 的请求用 `assertSessionOwned` 校验归属。
* **数据隔离**：`library.ts` 的会话、产物、错题读写都按 `requireAccountId()` 过滤（列表过滤、单条查询带 owner 条件、删除先筛出归属当前账户的 id）；设置（模型与语音配置）全局共用。
* **前端**：`LoginPage`（账号/密码，默认账号提示）；`App.tsx` 启动时查 `auth:current`，未登录只渲染登录页，登录后带令牌重连 WS；侧栏底部账户入口点开浮层含「设置」与「退出登录」；`SettingsModal` 新增「账户管理」（列表、新增、删除，root 与当前登录账号删除按钮禁用）；`agentSocket.setUrl()` 在登录/退出时切换带令牌地址并在未登录时禁止连接。

## 14. 本轮其它修复 `[已实现]`

* **答题进度持久化**：`shared/schemas/progress.schema.ts` 新增 `SessionQuizStateSchema` / `SessionQuizUiSchema` / `QuizAnswerSchema`；`services/sessionProgress.ts` 负责读写 `quiz_state_json` / `quiz_ui_json` / `checkpoint_block_id`、组装会话详情的答题恢复数据与按落库进度计算正确率；`teaching.ts` 在作答与生成变式题后 `persistRuntimeQuiz`，`restoreRuntime` 恢复运行时答题状态。
* **错题去重**：`library.upsertMistake()` 在同一账户下按题干（`content.question` 去空白比较）查找已有错题，命中只更新 `wrong_key`，未命中才新增；`teaching.ts` 答错改为调用它。
* **变式题归属**：`generateVariant` 不再调用 `appendBlocksToArtifact`，变式题只存在会话进度里；`restoreRuntime` 跳过旧产物里 `v-` 开头的变式题卡片。
* **检查点恢复**：`wsServer.handleCheckpoint` 落库检查点卡片并取消该会话旧的挂起提问；`lesson:checkpoint-done` 清除；`session:state` 返回 `checkpoint_block_id`，前端 `loadSession` 据此重新拉起检查点。
* **删除产物清缓存**：`audioPrebuild.removeArtifactAudioCache(artifactId)`（删除 `userData/audio-cache/<产物id>` 目录），`library.deleteArtifacts` 对每个归属当前账户的产物调用。
* **日志加固**：`logger.ts` 写日志前脱敏（`sk-*`、`Bearer *`、apiKey/password/hash/salt/token 等字段），单份日志超过 5MB 滚动并最多保留 3 份历史文件。
