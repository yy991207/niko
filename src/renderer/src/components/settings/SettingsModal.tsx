import { useEffect, useState, type ReactElement } from 'react'
import {
  DEFAULT_TTS_VOICE,
  TTS_VOICES,
  type SaveSettingsInput,
} from '@shared/schemas/settings.schema'
import { useSettingsStore } from '../../stores/useSettingsStore'
import { playBase64Audio } from '../../utils/audio'

interface Props {
  open: boolean
  onClose: () => void
}

interface Feedback {
  ok: boolean
  text: string
}

const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100'

export default function SettingsModal({ open, onClose }: Props): ReactElement | null {
  const settings = useSettingsStore((s) => s.settings)
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const saveSettings = useSettingsStore((s) => s.saveSettings)

  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')
  const [speechRate, setSpeechRate] = useState(1.0)
  const [autoPlayAudio, setAutoPlayAudio] = useState(true)
  const [ttsVoice, setTtsVoice] = useState<string>(DEFAULT_TTS_VOICE)
  const [hasApiKey, setHasApiKey] = useState(false)
  const [apiKeyMasked, setApiKeyMasked] = useState('')

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<Feedback | null>(null)
  const [testingTts, setTestingTts] = useState(false)
  const [ttsResult, setTtsResult] = useState<Feedback | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    void loadSettings().then(() => {
      const s = useSettingsStore.getState().settings
      if (!s) return
      setBaseUrl(s.baseUrl)
      setModelName(s.modelName)
      setSpeechRate(s.speechRate)
      setAutoPlayAudio(s.autoPlayAudio)
      setTtsVoice(s.ttsVoice || DEFAULT_TTS_VOICE)
      setHasApiKey(s.hasApiKey)
      setApiKeyMasked(s.apiKeyMasked)
      setApiKey('')
      setTestResult(null)
      setTtsResult(null)
      setError('')
    })
  }, [open, loadSettings])

  if (!open) return null

  const handleTestConnection = async (): Promise<void> => {
    setError('')
    if (!baseUrl.trim() || !modelName.trim()) {
      setTestResult({ ok: false, text: '请先填写接口地址和模型名称' })
      return
    }
    setTesting(true)
    setTestResult(null)
    try {
      const res = await window.tutorApi.testConnection({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        modelName: modelName.trim(),
      })
      setTestResult({ ok: res.ok, text: res.message })
    } catch {
      setTestResult({ ok: false, text: '测试失败，请检查设置内容' })
    } finally {
      setTesting(false)
    }
  }

  const handleTestTts = async (): Promise<void> => {
    setTestingTts(true)
    setTtsResult(null)
    try {
      const res = await window.tutorApi.testTts({ voice: ttsVoice, rate: speechRate })
      setTtsResult({ ok: res.ok, text: res.message })
      if (res.ok && res.audio) {
        playBase64Audio(res.audio.data_base64, res.audio.mime_type)
      }
    } catch {
      setTtsResult({ ok: false, text: '语音测试失败，请稍后重试' })
    } finally {
      setTestingTts(false)
    }
  }

  const handleSave = async (): Promise<void> => {
    setError('')
    if (!baseUrl.trim()) {
      setError('请填写 API Base URL')
      return
    }
    if (!modelName.trim()) {
      setError('请填写模型名称')
      return
    }
    if (!hasApiKey && !apiKey.trim()) {
      setError('请填写 API Key')
      return
    }
    const input: SaveSettingsInput = {
      baseUrl: baseUrl.trim(),
      apiKey: apiKey.trim() || undefined,
      modelName: modelName.trim(),
      speechRate,
      autoPlayAudio,
      ttsVoice,
    }
    setSaving(true)
    try {
      await saveSettings(input)
      onClose()
    } catch {
      setError('保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[88vh] w-full max-w-[560px] flex-col rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3">
          <h2 className="text-base font-semibold">设置</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-sm text-gray-500 hover:bg-gray-100"
          >
            关闭
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-gray-800">大模型（LLM）</h3>
            <div>
              <label className="mb-1 block text-xs text-gray-600" htmlFor="baseUrl">
                API Base URL
              </label>
              <input
                id="baseUrl"
                className={inputClass}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.deepseek.com/v1"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-gray-600" htmlFor="apiKey">
                API Key
              </label>
              <input
                id="apiKey"
                type="password"
                className={inputClass}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  hasApiKey ? `已保存（${apiKeyMasked}），留空表示不修改` : '请输入 API Key'
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-gray-600" htmlFor="modelName">
                模型名称
              </label>
              <input
                id="modelName"
                className={inputClass}
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="deepseek-chat"
              />
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={testing}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-60"
              >
                {testing ? '测试中…' : '测试连通性'}
              </button>
              {testResult && (
                <span className={`text-sm ${testResult.ok ? 'text-green-600' : 'text-red-600'}`}>
                  {testResult.text}
                </span>
              )}
            </div>
          </section>

          <section className="space-y-3 border-t border-gray-100 pt-4">
            <h3 className="text-sm font-semibold text-gray-800">语音（TTS）</h3>
            <div>
              <label className="mb-1 block text-xs text-gray-600" htmlFor="ttsVoice">
                音色
              </label>
              <select
                id="ttsVoice"
                className={inputClass}
                value={ttsVoice}
                onChange={(e) => setTtsVoice(e.target.value)}
              >
                {TTS_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-gray-600" htmlFor="speechRate">
                语速：{speechRate.toFixed(1)}x
              </label>
              <input
                id="speechRate"
                type="range"
                min={0.8}
                max={1.5}
                step={0.1}
                value={speechRate}
                onChange={(e) => setSpeechRate(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={autoPlayAudio}
                onChange={(e) => setAutoPlayAudio(e.target.checked)}
                className="h-4 w-4 accent-sky-600"
              />
              自动语音朗读
            </label>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void handleTestTts()}
                disabled={testingTts}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-60"
              >
                {testingTts ? '合成中…' : '测试朗读'}
              </button>
              {ttsResult && (
                <span className={`text-sm ${ttsResult.ok ? 'text-green-600' : 'text-red-600'}`}>
                  {ttsResult.text}
                </span>
              )}
            </div>
          </section>

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-gray-300 px-4 py-1.5 text-sm hover:bg-gray-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="rounded-lg bg-sky-600 px-4 py-1.5 text-sm text-white hover:bg-sky-700 disabled:opacity-60"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
