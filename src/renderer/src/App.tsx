import { useEffect, useState, type ReactElement } from 'react'
import SettingsModal from './components/settings/SettingsModal'
import { useSettingsStore } from './stores/useSettingsStore'
import { TTS_VOICES } from '@shared/schemas/settings.schema'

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
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-gray-200 bg-white px-6">
        <div className="flex items-center gap-2">
          <span className="text-base font-semibold">AI 同步教辅伴学</span>
          <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-500">Demo</span>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50"
        >
          设置
        </button>
      </header>

      <main className="flex flex-1 items-center justify-center overflow-y-auto p-6">
        <div className="w-full max-w-xl rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold">欢迎使用 AI 同步教辅伴学</h1>
          <p className="mt-2 text-sm text-gray-600">
            先完成大模型与语音配置，即可开始同步学习。课程学习功能将在下一阶段接入。
          </p>

          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
              <dt className="text-gray-600">大模型配置</dt>
              <dd className={llmReady ? 'text-green-600' : 'text-amber-600'}>
                {llmReady ? `已配置 · ${settings?.modelName}` : '未配置'}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
              <dt className="text-gray-600">语音配置</dt>
              <dd className="text-gray-700">
                {voiceLabel} · {settings?.speechRate?.toFixed(1) ?? '1.0'}x ·{' '}
                {settings?.autoPlayAudio ? '自动朗读' : '手动播放'}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="mt-5 rounded-lg bg-sky-600 px-4 py-2 text-sm text-white hover:bg-sky-700"
          >
            {llmReady ? '修改设置' : '去配置'}
          </button>
        </div>
      </main>

      <SettingsModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  )
}
