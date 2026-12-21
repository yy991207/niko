import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import {
  BookOpen,
  GraduationCap,
  Home,
  NotebookPen,
  Package,
  Settings,
  User,
} from 'lucide-react'
import SettingsModal from './components/settings/SettingsModal'
import ModePicker from './components/ModePicker'
import StudyPage from './pages/StudyPage'
import MistakeBookPage from './pages/MistakeBookPage'
import ArtifactsPage from './pages/ArtifactsPage'
import { useSettingsStore } from './stores/useSettingsStore'
import { useLessonStore } from './stores/useLessonStore'
import { useEduMode } from './stores/useEduMode'
import { audioQueue } from './audio/audioQueue'
import { agentSocket } from './agent/agentSocket'
import { AgentServerEvent } from '@shared/schemas/agent.schema'
import type { HumanRequestPayload, HumanResultPayload } from '@shared/schemas/agent.schema'
import type {
  AudioReadyPayload,
  InteractionStagePayload,
  LessonErrorPayload,
} from '@shared/schemas/ipc'
import type { LessonBlock } from '@shared/schemas/lesson.schema'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { TooltipProvider } from './components/ui/tooltip'
import { cn } from '@renderer/lib/utils'

type View = 'study' | 'artifacts' | 'mistakes'

const NAV_ITEMS: { view: View; label: string; icon: ReactNode }[] = [
  { view: 'study', label: '同步学习', icon: <BookOpen className="h-4 w-4" /> },
  { view: 'artifacts', label: '产物', icon: <Package className="h-4 w-4" /> },
  { view: 'mistakes', label: '错题本', icon: <NotebookPen className="h-4 w-4" /> },
]

export default function App(): ReactElement {
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const [modalOpen, setModalOpen] = useState(false)
  const [view, setView] = useState<View>('study')
  const eduMode = useEduMode((s) => s.mode)
  const chosen = useEduMode((s) => s.chosen)
  const setEduMode = useEduMode((s) => s.setMode)

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  // 教育模式写到 html 上，驱动 CSS 变量与样式变体切换
  useEffect(() => {
    document.documentElement.dataset.eduMode = eduMode
  }, [eduMode])

  // 配置 Agent WebSocket 地址，注册流式事件监听与音频队列联动
  useEffect(() => {
    agentSocket.configure(window.tutorApi.agentWsUrl)
    const offBlock = agentSocket.on(AgentServerEvent.lessonBlockReady, (payload) =>
      useLessonStore.getState().onBlockReady(payload as LessonBlock)
    )
    const offAudio = agentSocket.on(AgentServerEvent.lessonAudioReady, (payload) =>
      useLessonStore.getState().onAudioReady(payload as AudioReadyPayload)
    )
    const offEnd = agentSocket.on(AgentServerEvent.lessonStreamEnd, () =>
      useLessonStore.getState().onStreamEnd()
    )
    const offError = agentSocket.on(AgentServerEvent.lessonError, (payload) =>
      useLessonStore.getState().onLessonError(payload as LessonErrorPayload)
    )
    const offStage = agentSocket.on(AgentServerEvent.interactionStage, (payload) =>
      useLessonStore.getState().onInteractionStage(payload as InteractionStagePayload)
    )
    const offHumanRequest = agentSocket.on(AgentServerEvent.humanRequest, (payload) =>
      useLessonStore.getState().onHumanRequest(payload as HumanRequestPayload)
    )
    const offHumanCancel = agentSocket.on(AgentServerEvent.humanCancel, (payload) =>
      useLessonStore.getState().onHumanCancel(payload as { request_id: string; reason?: string })
    )
    const offHumanResult = agentSocket.on(AgentServerEvent.humanResult, (payload) =>
      useLessonStore.getState().onHumanResult(payload as HumanResultPayload)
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
      audioQueue.stopAll()
    }
  }, [])

  return (
    <TooltipProvider delayDuration={350}>
      {!chosen ? (
        <ModePicker />
      ) : (
        <div className="flex h-screen flex-col">
          <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border/70 bg-card px-4">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/15 personal:rounded-lg">
                  <GraduationCap className="h-[18px] w-[18px]" />
                </span>
                <span className="text-[15px] font-semibold tracking-tight">AI 同步教辅伴学</span>
                <Badge variant="secondary" className="hidden sm:inline-flex">
                  Demo
                </Badge>
              </div>
              <nav className="flex items-center gap-0.5 rounded-xl bg-muted/70 p-1 personal:rounded-lg">
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.view}
                    type="button"
                    onClick={() => setView(item.view)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 personal:rounded-md',
                      view === item.view
                        ? 'bg-card text-primary shadow-sm ring-1 ring-border/60'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                ))}
              </nav>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div
                role="group"
                aria-label="教育模式"
                className="flex items-center gap-0.5 rounded-full border border-border/80 bg-muted/50 p-0.5 personal:rounded-lg"
              >
                <button
                  type="button"
                  aria-pressed={eduMode === 'family'}
                  onClick={() => setEduMode('family')}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 personal:rounded-md',
                    eduMode === 'family'
                      ? 'bg-card text-primary shadow-sm ring-1 ring-border/60'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Home className="h-3.5 w-3.5" />
                  家庭教育
                </button>
                <button
                  type="button"
                  aria-pressed={eduMode === 'personal'}
                  onClick={() => setEduMode('personal')}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 personal:rounded-md',
                    eduMode === 'personal'
                      ? 'bg-card text-primary shadow-sm ring-1 ring-border/60'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <User className="h-3.5 w-3.5" />
                  个人教育
                </button>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-8 rounded-full px-3 personal:rounded-md"
                onClick={() => setModalOpen(true)}
              >
                <Settings />
                设置
              </Button>
            </div>
          </header>

          {view === 'study' && <StudyPage onOpenSettings={() => setModalOpen(true)} />}
          {view === 'artifacts' && <ArtifactsPage onGoStudy={() => setView('study')} />}
          {view === 'mistakes' && <MistakeBookPage />}

          <SettingsModal open={modalOpen} onClose={() => setModalOpen(false)} />
        </div>
      )}
    </TooltipProvider>
  )
}
