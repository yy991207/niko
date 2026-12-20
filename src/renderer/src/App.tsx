import { useEffect, useState, type ReactElement } from 'react'
import { Settings } from 'lucide-react'
import SettingsModal from './components/settings/SettingsModal'
import { useSettingsStore } from './stores/useSettingsStore'
import { TTS_VOICES } from '@shared/schemas/settings.schema'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './components/ui/card'

export default function App(): ReactElement {
  const settings = useSettingsStore((s) => s.settings)
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const [modalOpen, setModalOpen] = useState(false)

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  const llmReady = Boolean(settings?.baseUrl && settings?.modelName && settings?.hasApiKey)
  const voiceLabel =
    TTS_VOICES.find((v) => v.id === settings?.ttsVoice)?.label ?? settings?.ttsVoice ?? '未设置'

  return (
    <div className="flex h-screen flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-2">
          <span className="text-base font-semibold">AI 同步教辅伴学</span>
          <Badge variant="secondary">Demo</Badge>
        </div>
        <Button variant="outline" size="sm" onClick={() => setModalOpen(true)}>
          <Settings />
          设置
        </Button>
      </header>

      <main className="flex flex-1 items-center justify-center overflow-y-auto p-6">
        <Card className="w-full max-w-xl">
          <CardHeader>
            <CardTitle className="text-lg">欢迎使用 AI 同步教辅伴学</CardTitle>
            <CardDescription>
              先完成大模型与语音配置，即可开始同步学习。课程学习功能将在下一阶段接入。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm">
              <span className="text-muted-foreground">大模型配置</span>
              <span className={llmReady ? 'text-emerald-600' : 'text-amber-600'}>
                {llmReady ? `已配置 · ${settings?.modelName}` : '未配置'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm">
              <span className="text-muted-foreground">语音配置</span>
              <span>
                {voiceLabel} · {settings?.speechRate?.toFixed(1) ?? '1.0'}x ·{' '}
                {settings?.autoPlayAudio ? '自动朗读' : '手动播放'}
              </span>
            </div>
            <Button onClick={() => setModalOpen(true)}>
              {llmReady ? '修改设置' : '去配置'}
            </Button>
          </CardContent>
        </Card>
      </main>

      <SettingsModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  )
}
