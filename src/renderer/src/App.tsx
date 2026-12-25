import { useEffect, useState, type ReactElement } from 'react'
import SettingsModal from './components/settings/SettingsModal'
import AppSidebar, { type AppView } from './components/layout/AppSidebar'
import LoginPage from './components/LoginPage'
import StudyPage from './pages/StudyPage'
import LibraryPage from './pages/LibraryPage'
import type { AuthState } from '@shared/schemas/ipc'
import { useSettingsStore } from './stores/useSettingsStore'
import { useLessonStore } from './stores/useLessonStore'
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
import { TooltipProvider } from './components/ui/tooltip'

// 应用外壳：登录门禁 + 侧栏导航 + 主工作区 + 设置弹窗
export default function App(): ReactElement {
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const [modalOpen, setModalOpen] = useState(false)
  const [view, setView] = useState<AppView>('study')
  // 左侧栏收起/展开状态，持久化到本地；收起后主内容区自动占满剩余宽度
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(
    () => localStorage.getItem('app.sidebarCollapsed') !== '1'
  )
  const toggleSidebar = (): void => {
    setSidebarOpen((prev) => {
      const next = !prev
      localStorage.setItem('app.sidebarCollapsed', next ? '0' : '1')
      return next
    })
  }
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

  if (auth === undefined) {
    return (
      <TooltipProvider delayDuration={350}>
        <div />
      </TooltipProvider>
    )
  }

  if (!account) {
    return (
      <TooltipProvider delayDuration={350}>
        <div className="h-screen w-screen bg-[#f7f7f7]">
          <LoginPage onLoggedIn={setAuth} />
        </div>
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider delayDuration={350}>
      <div className="flex h-screen w-screen overflow-hidden bg-white text-foreground">
        {sidebarOpen && (
          <AppSidebar
            view={view}
            onNavigate={setView}
            onOpenSettings={() => setModalOpen(true)}
            account={account}
            onLogout={handleLogout}
          />
        )}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
          {view === 'study' && (
            <StudyPage
              onOpenSettings={() => setModalOpen(true)}
              onToggleSidebar={toggleSidebar}
            />
          )}
          {view === 'library' && <LibraryPage onOpenConversation={() => setView('study')} />}
        </main>
      </div>
      <SettingsModal open={modalOpen} onClose={() => setModalOpen(false)} account={account} />
    </TooltipProvider>
  )
}
