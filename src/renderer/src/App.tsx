import { useEffect, useState, type ReactElement } from 'react'
import { BookOpen, NotebookPen, Package, Settings } from 'lucide-react'
import SettingsModal from './components/settings/SettingsModal'
import StudyPage from './pages/StudyPage'
import MistakeBookPage from './pages/MistakeBookPage'
import ArtifactsPage from './pages/ArtifactsPage'
import { useSettingsStore } from './stores/useSettingsStore'
import { useLessonStore } from './stores/useLessonStore'
import { audioQueue } from './audio/audioQueue'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'

type View = 'study' | 'artifacts' | 'mistakes'

export default function App(): ReactElement {
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const [modalOpen, setModalOpen] = useState(false)
  const [view, setView] = useState<View>('study')

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  // 注册主进程流式事件监听与音频队列联动
  useEffect(() => {
    const offBlock = window.tutorApi.onBlockReady((block) =>
      useLessonStore.getState().onBlockReady(block)
    )
    const offAudio = window.tutorApi.onAudioReady((payload) =>
      useLessonStore.getState().onAudioReady(payload)
    )
    const offEnd = window.tutorApi.onStreamEnd(() => useLessonStore.getState().onStreamEnd())
    const offError = window.tutorApi.onLessonError((payload) =>
      useLessonStore.getState().onLessonError(payload)
    )
    const offStage = window.tutorApi.onInteractionStage((payload) =>
      useLessonStore.getState().onInteractionStage(payload)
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
      audioQueue.stopAll()
    }
  }, [])

  return (
    <div className="flex h-screen flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold">AI 同步教辅伴学</span>
            <Badge variant="secondary">Demo</Badge>
          </div>
          <nav className="flex items-center gap-1">
            <Button
              variant={view === 'study' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setView('study')}
            >
              <BookOpen />
              同步学习
            </Button>
            <Button
              variant={view === 'artifacts' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setView('artifacts')}
            >
              <Package />
              产物
            </Button>
            <Button
              variant={view === 'mistakes' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setView('mistakes')}
            >
              <NotebookPen />
              错题本
            </Button>
          </nav>
        </div>
        <Button variant="outline" size="sm" onClick={() => setModalOpen(true)}>
          <Settings />
          设置
        </Button>
      </header>

      {view === 'study' && <StudyPage onOpenSettings={() => setModalOpen(true)} />}
      {view === 'artifacts' && <ArtifactsPage />}
      {view === 'mistakes' && <MistakeBookPage />}

      <SettingsModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  )
}
