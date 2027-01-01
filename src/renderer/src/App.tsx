import { useEffect, useState, type ReactElement } from 'react'
import SettingsPage from './components/settings/SettingsPage'
import AppSidebar, { type AppView } from './components/layout/AppSidebar'
import LoginPage from './components/LoginPage'
import StudyPage from './pages/StudyPage'
import LibraryPage from './pages/LibraryPage'
import type { AuthState, LearningSessionDTO } from '@shared/schemas/ipc'
import { useSettingsStore } from './stores/useSettingsStore'
import { useLessonStore } from './stores/useLessonStore'
import { agentSocket } from './agent/agentSocket'
import { AgentServerEvent } from '@shared/schemas/agent.schema'
import { isMacPlatform } from './lib/utils'
import type {
  AutoRetryPayload,
  BtwDeltaPayload,
  BtwMessage,
  ChatDeltaPayload,
  ChatTracePayload,
  CompactingPayload,
  ConversationQueuePayload,
  SessionUsageEventPayload,
} from '@shared/schemas/agent.schema'
import { TooltipProvider } from './components/ui/tooltip'
import { useIsNarrow } from './lib/useIsNarrow'

// 应用外壳：登录门禁 + 侧栏导航 + 主工作区（设置页整窗接管）
export default function App(): ReactElement {
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const [modalOpen, setModalOpen] = useState(false)
  const [view, setView] = useState<AppView>('study')
  const isNarrow = useIsNarrow()
  // 左侧栏收起/展开状态（桌面宽屏），持久化到本地；收起后主内容区自动占满剩余宽度
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(
    () => localStorage.getItem('app.sidebarCollapsed') !== '1'
  )
  // 窄屏抽屉侧栏开合：独立状态，默认关闭，不读写桌面收起偏好
  const [drawerOpen, setDrawerOpen] = useState(false)
  // 窄屏与宽屏共用同一开关入口：窄屏切抽屉，宽屏切持久化侧栏
  const toggleSidebar = (): void => {
    if (isNarrow) {
      setDrawerOpen((prev) => !prev)
      return
    }
    setSidebarOpen((prev) => {
      const next = !prev
      localStorage.setItem('app.sidebarCollapsed', next ? '0' : '1')
      return next
    })
  }
  const closeDrawer = (): void => setDrawerOpen(false)
  // 窗口从宽变窄（或反向）时收起抽屉，避免残留展开浮层
  useEffect(() => {
    setDrawerOpen(false)
  }, [isNarrow])
  const effectiveSidebarOpen = isNarrow ? drawerOpen : sidebarOpen
  // 窄屏导航后自动收起抽屉（选会话/新建会话/切换资料库等）
  const handleNavigate = (next: AppView): void => {
    setView(next)
    if (isNarrow) setDrawerOpen(false)
  }
  // 打开设置整页时收起抽屉，返回后不会残留展开浮层
  const handleOpenSettings = (): void => {
    if (isNarrow) setDrawerOpen(false)
    setModalOpen(true)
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

  // 未登录时断开对话服务连接；登录后带上本次登录签发的令牌重连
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
    setDrawerOpen(false)
    setAuth({ account: null, ws_token: '' })
  }

  // 注册主对话 WebSocket 事件监听
  useEffect(() => {
    const offSessionUpdated = agentSocket.on(AgentServerEvent.sessionUpdated, (payload) =>
      useLessonStore.getState().onSessionUpdated(payload as { session_id: string })
    )
    const offSessionCreated = agentSocket.on(AgentServerEvent.sessionCreated, (payload) =>
      useLessonStore.getState().onSessionCreated(payload as { session_id: string })
    )
    const offChatTrace = agentSocket.on(AgentServerEvent.chatTrace, (payload) =>
      useLessonStore.getState().onChatTrace(payload as ChatTracePayload)
    )
    const offChatDelta = agentSocket.on(AgentServerEvent.chatDelta, (payload) =>
      useLessonStore.getState().onChatDelta(payload as ChatDeltaPayload)
    )
    const offSessionUsage = agentSocket.on(AgentServerEvent.sessionUsage, (payload) =>
      useLessonStore.getState().onSessionUsage(payload as SessionUsageEventPayload)
    )
    const offBtwUpdated = agentSocket.on(AgentServerEvent.btwUpdated, (payload) =>
      useLessonStore.getState().onBtwUpdated(payload as BtwMessage)
    )
    const offBtwDelta = agentSocket.on(AgentServerEvent.btwDelta, (payload) =>
      useLessonStore.getState().onBtwDelta(payload as BtwDeltaPayload)
    )
    const offCompacting = agentSocket.on(AgentServerEvent.compacting, (payload) =>
      useLessonStore.getState().onCompacting(payload as CompactingPayload)
    )
    const offAutoRetry = agentSocket.on(AgentServerEvent.autoRetry, (payload) =>
      useLessonStore.getState().onAutoRetry(payload as AutoRetryPayload)
    )
    const offConversationQueue = agentSocket.on(AgentServerEvent.conversationQueue, (payload) =>
      useLessonStore.getState().onConversationQueue(payload as ConversationQueuePayload)
    )
    const offSessionRunState = agentSocket.on(AgentServerEvent.sessionRunState, (payload) =>
      useLessonStore.getState().onSessionRunState(payload as { session_id: string; state: LearningSessionDTO['replyState'] })
    )
    return () => {
      offSessionUpdated()
      offSessionCreated()
      offChatTrace()
      offChatDelta()
      offSessionUsage()
      offSessionRunState()
      offBtwUpdated()
      offBtwDelta()
      offCompacting()
      offAutoRetry()
      offConversationQueue()
      useLessonStore.getState().stopChatSpeech()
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
        <div className="h-screen w-screen bg-muted">
          <LoginPage onLoggedIn={setAuth} />
        </div>
      </TooltipProvider>
    )
  }

  // 设置页整窗显示，覆盖侧栏与主工作区
  if (modalOpen) {
    return (
      <TooltipProvider delayDuration={350}>
        <SettingsPage onClose={() => setModalOpen(false)} account={account} />
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider delayDuration={350}>
      {/* macOS 窗口为透明以透出 vibrancy，根节点不能铺底色；主工作区自带 bg-background */}
      <div
        className={`app-shell flex h-screen w-screen overflow-hidden text-foreground ${isMacPlatform ? 'bg-transparent' : 'bg-background'}`}
      >
        {/* 侧栏常驻挂载，展开/收起由组件内部宽度过渡完成动画；窄屏下改为抽屉浮层 */}
        <AppSidebar
          view={view}
          onNavigate={handleNavigate}
          onOpenSettings={handleOpenSettings}
          account={account}
          onLogout={handleLogout}
          onToggleSidebar={toggleSidebar}
          open={effectiveSidebarOpen}
          overlayMode={isNarrow}
          onCloseOverlay={closeDrawer}
        />
        <main className="app-main-region flex min-h-0 min-w-0 flex-1 flex-col bg-background">
          {view === 'study' && (
            <StudyPage
              onOpenSettings={handleOpenSettings}
              onToggleSidebar={toggleSidebar}
              sidebarOpen={effectiveSidebarOpen}
            />
          )}
          {view === 'library' && (
            <LibraryPage
              onOpenConversation={() => handleNavigate('study')}
              sidebarOpen={effectiveSidebarOpen}
              onToggleSidebar={toggleSidebar}
            />
          )}
        </main>
      </div>
    </TooltipProvider>
  )
}
