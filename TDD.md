# 技术架构与设计文档（TDD）：AI-Tutor V1.0

## 1. 架构总览与技术选型

### 1.1 设计原则
* **单进程一体化交付**：基于 Electron 打包为独立桌面安装包，用户无需手动安装 Node.js 或 Python 环境，开箱即用。
* **纯本地零外部依赖**：数据存储采用嵌入式 SQLite（无需安装数据库服务），密钥采用系统级硬件加密存储，不依赖任何第三方业务后端。
* **端到端强类型契约**：通过 `shared/schemas` 中的 Zod 规则统一约束大模型结构化输出、IPC 通信载荷与前端 UI 渲染类型。
* **低延迟音画同步**：采用“流式增量 JSON 解析 + 逐块 TTS 音频队列调度”，实现首张卡片 2 秒内出声。

### 1.2 核心技术栈清单

| 层级 | 技术选型 | 选型理由 |
| :--- | :--- | :--- |
| **桌面容器** | Electron + `electron-vite` | 成熟跨平台桌面方案，`electron-vite` 提供主进程/预加载/渲染进程一体化构建与热更新。 |
| **前端框架** | React 18 + TypeScript + Tailwind CSS | 组件生态丰富，适合快速构建教辅卡片与微交互气泡。 |
| **前端状态与工具** | Zustand + `react-katex` + `react-idle-timer` | Zustand 管理课程与音频播放队列；`react-katex` 渲染数学公式；`react-idle-timer` 监控 30 秒卡壳超时。 |
| **本地后端（Main）** | Node.js (TS) + Pi Agent + `partial-json` | 主进程托管 Agent 推理循环，`partial-json` 实现流式 JSON 片段实时拆块。 |
| **本地存储** | SQLite (`better-sqlite3`) + Drizzle ORM | 轻量零配置本地数据库，Drizzle 提供纯 TS 类型安全的表结构定义与查询。 |
| **语音引擎** | `node-edge-tts` (TTS) + Web Audio API | 主进程生成高质量中文语音流推送至前端播放，无需用户额外申请语音服务商 Key。 |
| **共享契约** | Zod (`shared/schemas`) | 一份代码同时负责大模型输出校验、IPC 数据校验与 TS 类型推导。 |

---

## 2. 目录结构映射

```text
ai-tutor/
├── src/
│   ├── renderer/                  # React 渲染进程（UI 与交互层）
│   │   ├── components/
│   │   │   ├── tracker/           # 行为监控容器（TrackBlock、SelectionPopover 划词气泡）
│   │   │   ├── textbook/          # 教辅四段式卡片（知识点/典例/易错点/小测）与 KaTeX 渲染
│   │   │   ├── audio/             # 音画同步控制器与顶部/底部语音状态条
│   │   │   └── settings/          # 模型 BaseURL/Key 配置与测试连通性弹窗
│   │   ├── pages/                 # 主学习页（StudyPage）、本地错题本页（MistakeBookPage）
│   │   ├── hooks/                 # useAudioSync（音频队列与 DOM 滚动高亮）、useTextSelection
│   │   └── stores/                # useLessonStore（卡片列表、当前阶段、语速与节奏状态）
│   │
│   ├── main/                      # Electron 主进程（业务逻辑与数据层）
│   │   ├── ipc/                   # IPC 处理器注册（支持 invoke 请求与 webContents.send 流式推送）
│   │   ├── agent/                 # Pi Agent 封装、流式增量解析器、Zod 校验与自动重试
│   │   ├── teaching/              # 《七天学案》Prompt 模板、控纲约束、V1.0 交互事件路由策略
│   │   ├── services/              # LessonService（课程）、QuizService（批改/错题）、SpeechService（TTS）
│   │   ├── database/              # SQLite 连接初始化、Drizzle Schema 定义与本地迁移脚本
│   │   ├── storage/               # 本地音频临时缓存目录管理
│   │   └── providers/             # OpenAI 兼容客户端工厂 & Electron safeStorage 密钥加密存储
│   │
│   └── preload/                   # 安全隔离桥接层
│       └── index.ts               # 通过 contextBridge 暴露类型安全的 window.api
│
├── shared/                        # 前后端共享代码（零运行时环境依赖）
│   ├── schemas/                   # Zod Schema 定义（lesson.schema.ts, event.schema.ts）
│   └── types/                     # 由 z.infer 导出的共享 TypeScript 类型
│
└── package.json
```

---

## 3. 核心业务数据流设计

### 3.1 课程生成与音画同步流（下行链路）

```text
[用户输入章节] 
    │  (1) ipcRenderer.invoke('lesson:start', { chapter })
    ▼
[Main: Teaching Engine] ──组装《七天学案》System Prompt + 当前节奏偏好
    │  (2) 发起 Streaming 请求
    ▼
[Main: Pi Agent + Provider] ──接收大模型增量 Token 流
    │  (3) partial-json 实时解析，每当一个完整 Block 闭合且通过 Zod 校验
    ├──────────────────────────────────────────┐
    ▼                                          ▼
[IPC: 'lesson:block-ready']           [Main: SpeechService]
    │ 推送单张教辅卡片 JSON                     │ 调用 TTS 合成该 Block 的 voice_script
    ▼                                          ▼
[Renderer: LessonStore]               [IPC: 'lesson:audio-ready']
    │ 渲染卡片（公式由 KaTeX 排版）             │ 推送音频 Buffer / 本地文件路径
    └──────────────────┬───────────────────────┘
                       ▼
          [Renderer: AudioSync Queue]
          按序播放音频 -> 自动高亮对应 block_id 卡片并平滑滚动居中
```

### 3.2 微交互监控与打断反馈流（上行链路）

```text
[用户触发任意交互]（点击选项 / 划词点“没看懂” / 点提问胶囊 / 调节奏 / 30秒发呆 / 语音文字输入）
    │
    ├──► 1. [Renderer: AudioSync Queue] 立即执行打断（Barge-in）：暂停当前音频并清空未播放队列
    │
    ├──► 2. [Renderer: TrackBlock] 封装标准化 UserEvent 对象
    │
    └──► 3. ipcRenderer.invoke('teaching:handle-event', userEvent)
                │
                ▼
         [Main: Teaching Router] 根据 event_type 分发处理：
           ├── OPTION_CLICK ────► 校验答案 -> 写入 SQLite（错题入库）-> 流式返回解析与同源变式题
           ├── HINT_CLICK ──────► 提取当前题 hint -> 流式返回启发式引导语音（不泄底）
           ├── TEXT_SELECTION ──► 结合划选文本 + 所属卡片上下文 -> 流式返回生活化通俗拆解
           ├── CHIP_QUESTION ───► 结合预设问题 -> 流式返回专项解答卡片与语音
           ├── PACE_ADJUST ─────► 更新会话节奏状态（慢速细讲 / 快速拔高）-> 调整后续 Prompt 策略
           ├── IDLE_TIMEOUT ────► 触发轻声关怀提示（标记该题已触发过，防重复打扰）
           └── USER_INPUT ──────► 结合当前 active_block_id 进行防超纲答疑
```

---

## 4. 共享数据契约（`shared/schemas`）

### 4.1 教辅卡片输出协议（`lesson.schema.ts`）
大模型必须严格输出符合以下 Zod 结构的 JSON 数组，确保界面渲染与语音播报分离：

```typescript
import { z } from 'zod'

// 1. 知识梳理卡片
export const KnowledgePointBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('KNOWLEDGE_POINT'),
  title: z.string(),
  content: z.object({
    definition: z.string(),              // 核心概念定义（支持 LaTeX）
    tips: z.array(z.string()).max(3),    // 温馨提示（做题隐含规则）
    preset_questions: z.array(z.string()).max(2), // 卡片底部“猜你想问”快捷胶囊
  }),
  voice_script: z.string(),              // 纯口语化讲课稿（严禁出现 LaTeX 源码符号）
})

// 2. 典例精讲卡片
export const ExampleProblemBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('EXAMPLE_PROBLEM'),
  title: z.string(),
  content: z.object({
    question: z.string(),
    analysis: z.string(),                // 破题思路
    solution: z.string(),                // 规范解答步骤（含单位）
  }),
  voice_script: z.string(),
})

// 3. 易错剖析卡片
export const PitfallAnalysisBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('PITFALL_ANALYSIS'),
  title: z.string(),
  content: z.object({
    pitfall_name: z.string(),            // 易错点命名（如：忽略 0 的特殊性）
    trap_question: z.string(),           // 针对性陷阱例题
    answer: z.string(),
    attention: z.string(),               // 一句话避坑注意
  }),
  voice_script: z.string(),
})

// 4. 同步小测卡片（前端默认隐藏 correct_answer 与 analysis）
export const InteractiveQuizBlockSchema = z.object({
  block_id: z.string(),
  type: z.literal('INTERACTIVE_QUIZ'),
  title: z.string(),
  difficulty: z.enum(['BASIC', 'APPLICATION', 'TRAP']), // 基础题 / 应用题 / 易错陷阱题
  content: z.object({
    question: z.string(),
    options: z.array(
      z.object({
        key: z.enum(['A', 'B', 'C', 'D']),
        text: z.string(),
      })
    ).length(4),
    correct_answer: z.enum(['A', 'B', 'C', 'D']),
    hint: z.string(),                    // 点击“我需要一点提示”时播报的启发线索
    analysis: z.string(),                // 答错或交卷后展开的解析
    attention: z.string(),               // 易错提醒
  }),
  voice_script: z.string(),
})

export const LessonBlockSchema = z.discriminatedUnion('type', [
  KnowledgePointBlockSchema,
  ExampleProblemBlockSchema,
  PitfallAnalysisBlockSchema,
  InteractiveQuizBlockSchema,
])
```

### 4.2 前端监控事件协议（`event.schema.ts`）

```typescript
import { z } from 'zod'

export const UserEventSchema = z.object({
  session_id: z.string(),
  chapter: z.string(),
  active_block_id: z.string().nullable(),
  event_type: z.enum([
    'OPTION_CLICK',         // 点击小测选项
    'HINT_CLICK',           // 点击求助提示
    'BLOCK_REPLAY',         // 点击卡片重听
    'IDLE_TIMEOUT',         // 30秒无操作卡壳超时
    'TEXT_SELECTION_ASK',   // 划词点击“没看懂这步”
    'CHIP_QUESTION_CLICK',  // 点击“猜你想问”胶囊
    'PACE_ADJUST',          // 点击“太快了 / 太简单”
    'USER_INPUT',           // 语音转文字或底部输入框提问
  ]),
  payload: z.object({
    selected_key: z.enum(['A', 'B', 'C', 'D']).optional(),
    selected_text: z.string().optional(),     // 划词追问时的选中片段
    chip_question: z.string().optional(),     // 点击的预设问题文本
    pace_direction: z.enum(['SLOWER', 'FASTER']).optional(),
    user_message: z.string().optional(),      // 自由输入文本
    idle_seconds: z.number().optional(),
  }),
})
```

---

## 5. 本地数据库设计（SQLite + Drizzle ORM）

数据库文件存放于 Electron 的 `app.getPath('userData')/ai-tutor.db` 目录下，V1.0 包含以下 **3 张核心表**：

### 5.1 `app_settings`（用户偏好设置表）
*注：敏感字段 `api_key` 不明文存库，而是通过 Electron `safeStorage.encryptString()` 加密后存入 `encrypted_api_key` 字段。*

| 字段名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `INTEGER PK` | 固定为 `1`（单用户配置） |
| `base_url` | `TEXT` | 模型接口地址（如 `https://deepseek.com`） |
| `encrypted_api_key` | `TEXT` | 经过系统硬件加密后的 Base64 密钥字符串 |
| `model_name` | `TEXT` | 模型标识（如 `deepseek-chat`、`qwen-plus`） |
| `speech_rate` | `REAL` | 基础语速倍率（默认 `1.0`） |
| `auto_play_audio` | `INTEGER` | 是否开启自动语音讲课（`1` 开启 / `0` 关闭） |

### 5.2 `learning_sessions`（章节学习进度表）

| 字段名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `TEXT PK` | UUID 会话 ID |
| `subject` | `TEXT` | 学科与年级（如 `七年级数学上册`） |
| `chapter` | `TEXT` | 章节/知识点名称（如 `1.2.3 相反数`） |
| `status` | `TEXT` | `IN_PROGRESS`（学习中） / `MASTERED`（已通关） |
| `blocks_json` | `TEXT` | 本节课生成的完整教辅卡片 JSON 备份（支持离线复习） |
| `created_at` | `INTEGER` | 创建时间戳 |
| `updated_at` | `INTEGER` | 最近学习时间戳 |

### 5.3 `mistake_records`（本地错题本表）

| 字段名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | `TEXT PK` | UUID 错题记录 ID |
| `session_id` | `TEXT FK` | 关联的学习会话 ID |
| `chapter` | `TEXT` | 所属章节（用于错题本按章节筛选） |
| `question_json` | `TEXT` | 完整题目 JSON（题干、选项、正确答案、解析、易错注意） |
| `wrong_key` | `TEXT` | 学生首次选错的选项（如 `A`） |
| `retry_count` | `INTEGER` | 重练次数 |
| `is_resolved` | `INTEGER` | 是否已通过变式题巩固（`0` 未解决 / `1` 已掌握） |
| `created_at` | `INTEGER` | 错题收录时间戳 |

---

## 6. IPC 通信接口规范（`src/preload`）

通过 `contextBridge.exposeInMainWorld('tutorApi', ...)` 向渲染进程暴露以下强类型接口：

```typescript
export interface TutorBridgeApi {
  // 1. 配置管理
  getSettings: () => Promise<AppSettingsDTO>
  saveSettings: (input: SaveSettingsInput) => Promise<{ success: boolean }>
  testConnection: (input: TestConnectionInput) => Promise<{ ok: boolean; message: string }>

  // 2. 教学指令（触发主进程流式生成）
  startLesson: (chapter: string) => Promise<{ sessionId: string }>
  sendInteraction: (event: UserEvent) => Promise<void>

  // 3. 流式下行事件监听（Main -> Renderer）
  onBlockReady: (callback: (block: LessonBlock) => void) => () => void
```
