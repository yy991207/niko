import { useEffect, useState, type ReactElement } from 'react'
import { BookOpen, GraduationCap, LogOut, NotebookPen, Package, Settings } from 'lucide-react'
import SettingsModal from './components/settings/SettingsModal'
import ModePicker from './components/ModePicker'
import SkinPicker from './components/SkinPicker'
import LoginPage from './components/LoginPage'
import StudyPage from './pages/StudyPage'
import MistakeBookPage from './pages/MistakeBookPage'
import ArtifactsPage from './pages/ArtifactsPage'
import type { AuthState } from '@shared/schemas/ipc'
import { useSettingsStore } from './stores/useSettingsStore'
import { useLessonStore } from './stores/useLessonStore'
import { useEduMode } from './stores/useEduMode'
import { audioQueue } from './audio/audioQueue'
import { agentSocket } from './agent/agentSocket'
import { AgentServerEvent } from '@shared/schemas/agent.schema'
import type { ChatTracePayload, HumanRequestPayload, HumanResultPayload } from '@shared/schemas/agent.schema'
import type {
  AudioReadyPayload,
  InteractionStagePayload,
  LessonErrorPayload,
} from '@shared/schemas/ipc'
import type { LessonBlock } from '@shared/schemas/lesson.schema'
import { Badge } from './components/ui/badge'
import { GlassBadge } from './components/liquid-glass/glass-badge'
import { TooltipProvider } from './components/ui/tooltip'
import { GlassButton } from './components/liquid-glass/glass-button'
import { GlassTabs } from './components/liquid-glass/glass-tabs'

type View = 'study' | 'artifacts' | 'mistakes'

const NAV_ITEMS: { value: View; label: string; icon: ReactElement }[] = [
  { value: 'study', label: '同步学习', icon: <BookOpen /> },
  { value: 'artifacts', label: '产物', icon: <Package /> },
  { value: 'mistakes', label: '错题本', icon: <NotebookPen /> },
]

export default function App(): ReactElement {
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const [modalOpen, setModalOpen] = useState(false)
  const [view, setView] = useState<View>('study')
  const eduMode = useEduMode((s) => s.mode)
  const chosen = useEduMode((s) => s.chosen)
  // undefined 表示正在检查本地登录状态
  const [auth, setAuth] = useState<AuthState | undefined>(undefined)
  const account = auth?.account ?? null

  useEffect(() => {
    void window.tutorApi
      .getAuthState()
      .then((state) => setAuth(state))
      .catch(() => setAuth({ account: null, ws_token: '' }))
  }, [])

  useEffect(() => {
    if (!account) return
    void loadSettings()
  }, [account, loadSettings])

  // 未登录时断开教学服务连接；登录后带上本次登录签发的令牌重连
  useEffect(() => {
    const base = window.tutorApi.agentWsUrl
    if (auth?.account && auth.ws_token) {
      agentSocket.setUrl(`${base}?token=${encodeURIComponent(auth.ws_token)}`)
    } else if (auth) {
      agentSocket.setUrl(`${base}?token=`)
    }
  }, [auth])

  const handleLogout = async (): Promise<void> => {
    try {
      await window.tutorApi.logout()
    } catch {
      // 退出失败也回到登录页
    }
    useLessonStore.getState().reset()
    setView('study')
    setModalOpen(false)
    setAuth({ account: null, ws_token: '' })
  }

  // 教育模式写到 html 上，驱动 CSS 变量与样式变体切换
  useEffect(() => {
    document.documentElement.dataset.eduMode = eduMode
  }, [eduMode])

  // 配置 Agent WebSocket 地址，注册流式事件监听与音频队列联动
  useEffect(() => {
    // 只处理当前打开会话的流式事件：切到其他会话时，后台会话的事件不能污染当前页面
    const forCurrentSession =
      (handler: (payload: unknown) => void) =>
      (payload: unknown, msg: { session_id?: string | null }) => {
        const payloadSid =
          payload && typeof payload === 'object' && 'session_id' in payload
            ? ((payload as { session_id?: string | null }).session_id ?? null)
            : null
        const sid = msg.session_id ?? payloadSid
        if (sid && sid !== useLessonStore.getState().sessionId) return
        handler(payload)
      }
    const offBlock = agentSocket.on(
      AgentServerEvent.lessonBlockReady,
      forCurrentSession((payload) => useLessonStore.getState().onBlockReady(payload as LessonBlock))
    )
    const offAudio = agentSocket.on(
      AgentServerEvent.lessonAudioReady,
      forCurrentSession((payload) =>
        useLessonStore.getState().onAudioReady(payload as AudioReadyPayload)
      )
    )
    const offEnd = agentSocket.on(
      AgentServerEvent.lessonStreamEnd,
      forCurrentSession(() => useLessonStore.getState().onStreamEnd())
    )
    const offError = agentSocket.on(
      AgentServerEvent.lessonError,
      forCurrentSession((payload) =>
        useLessonStore.getState().onLessonError(payload as LessonErrorPayload)
      )
    )
    const offStage = agentSocket.on(
      AgentServerEvent.interactionStage,
      forCurrentSession((payload) =>
        useLessonStore.getState().onInteractionStage(payload as InteractionStagePayload)
      )
    )
    const offHumanRequest = agentSocket.on(
      AgentServerEvent.humanRequest,
      forCurrentSession((payload) =>
        useLessonStore.getState().onHumanRequest(payload as HumanRequestPayload)
      )
    )
    const offHumanCancel = agentSocket.on(
      AgentServerEvent.humanCancel,
      forCurrentSession((payload) =>
        useLessonStore.getState().onHumanCancel(payload as { request_id: string; reason?: string })
      )
    )
    const offHumanResult = agentSocket.on(
      AgentServerEvent.humanResult,
      forCurrentSession((payload) =>
        useLessonStore.getState().onHumanResult(payload as HumanResultPayload)
      )
    )
    const offSessionUpdated = agentSocket.on(AgentServerEvent.sessionUpdated, (payload) =>
      useLessonStore.getState().onSessionUpdated(payload as { session_id: string })
    )
    const offSessionCreated = agentSocket.on(AgentServerEvent.sessionCreated, (payload) =>
      useLessonStore.getState().onSessionCreated(payload as { session_id: string })
    )
    const offChatTrace = agentSocket.on(AgentServerEvent.chatTrace, (payload) =>
      useLessonStore.getState().onChatTrace(payload as ChatTracePayload)
    )
    audioQueue.onSegmentEnd = (payload) =>
      useLessonStore.getState().onSegmentEnd(payload)
    audioQueue.onActive = (blockId, section) => {
      const state = useLessonStore.getState()
      if (blockId) {
        state.setActiveBlock(blockId)
      }
      // 检查点/费曼提问期间保留当前段落高亮，等继续播放时再更新
      if (!section && (state.checkpoint || state.feynman)) return
      // blockId 为 null 表示音频队列清空，只清除段落高亮，保留卡片选中状态
      state.setActiveSection(section)
    }
    audioQueue.onStateChange = (state) => {
      useLessonStore.setState({ audioPlaying: state.playing, audioPaused: state.paused })
    }
    audioQueue.onCourseReady = (ready) => {
      useLessonStore.getState().setCanResumeCourse(ready)
    }
    return () => {
      offBlock()
      offAudio()
      offEnd()
      offError()
      offStage()
      offHumanRequest()
      offHumanCancel()
      offHumanResult()
      offSessionUpdated()
      offSessionCreated()
      offChatTrace()
      useLessonStore.getState().stopChatSpeech()
      audioQueue.stopAll()
    }
  }, [])

  if (auth === undefined) return <TooltipProvider delayDuration={350}><div /></TooltipProvider>
  if (!account) {
    return (
      <TooltipProvider delayDuration={350}>
        <div className="app-backdrop app-backdrop-neutral" aria-hidden />
        <LoginPage onLoggedIn={setAuth} />
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider delayDuration={350}>
      <div className={chosen ? 'app-backdrop' : 'app-backdrop app-backdrop-neutral'} aria-hidden />
      {!chosen ? (
        <ModePicker />
      ) : (
        <div className="relative z-10 flex h-screen flex-col">
          <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border/50 bg-card/55 px-4 backdrop-blur-xl">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/15 personal:rounded-lg">
                  <GraduationCap className="h-[18px] w-[18px]" />
                </span>
                <span className="text-[15px] font-semibold tracking-tight">AI 同步教辅伴学</span>
                {eduMode === 'apple' ? (
                  <GlassBadge className="bg-[#0071e3]">Demo</GlassBadge>
                ) : (
                  <Badge variant="secondary" className="hidden sm:inline-flex">
                    Demo
                  </Badge>
                )}
              </div>
              <GlassTabs<View>
                aria-label="主页面"
                value={view}
                onValueChange={setView}
                options={NAV_ITEMS}
                size="md"
                highlightClassName="bg-white/85"
              />
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span className="hidden text-[13px] text-muted-foreground sm:inline">
                {account.username}
              </span>
              <SkinPicker />
              <GlassButton
                size="md"
                material="clear"
                className="text-foreground"
                icon={<Settings />}
                iconPosition="start"
                onClick={() => setModalOpen(true)}
              >
                设置
              </GlassButton>
              <GlassButton
                size="md"
                material="clear"
                className="text-foreground"
                icon={<LogOut />}
                iconPosition="start"
                onClick={() => void handleLogout()}
              >
                退出登录
              </GlassButton>
            </div>
          </header>

          {view === 'study' && <StudyPage onOpenSettings={() => setModalOpen(true)} />}
          {view === 'artifacts' && <ArtifactsPage onGoStudy={() => setView('study')} />}
          {view === 'mistakes' && <MistakeBookPage />}

          <SettingsModal
            open={modalOpen}
            onClose={() => setModalOpen(false)}
            account={account}
          />
        </div>
      )}
    </TooltipProvider>
  )
}
