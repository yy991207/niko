import { useEffect, useState, type ReactElement } from 'react'
import {
  DEFAULT_TTS_VOICE,
  TTS_VOICES,
  type SaveSettingsInput,
} from '@shared/schemas/settings.schema'
import { useSettingsStore } from '../../stores/useSettingsStore'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_CLASS, SKIN_ACCENT_HEX } from '../../lib/skins'
import { playBase64Audio } from '../../utils/audio'
import { GlassButton } from '../liquid-glass/glass-button'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../liquid-glass/glass-dialog'
import { GlassInput } from '../liquid-glass/glass-input'
import { GlassSelect } from '../liquid-glass/glass-select'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'

interface Props {
  open: boolean
  onClose: () => void
}

interface Feedback {
  ok: boolean
  text: string
}

export default function SettingsModal({ open, onClose }: Props): ReactElement | null {
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const saveSettings = useSettingsStore((s) => s.saveSettings)
  const eduMode = useEduMode((s) => s.mode)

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
      setSpeechRate(1.0)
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
    <GlassDialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose()
      }}
    >
      <GlassDialogContent className="max-h-[88vh] overflow-hidden">
        <GlassDialogTitle>设置</GlassDialogTitle>
        <GlassDialogDescription>配置大模型与语音参数，配置保存在本机。</GlassDialogDescription>

        <div className="min-h-0 max-h-[calc(88vh-190px)] space-y-3 overflow-y-auto overflow-x-hidden px-1 pb-1 pt-1">
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">大模型（LLM）</h3>
            <div className="space-y-0.5">
              <span className="block px-1 text-xs text-muted-foreground">API Base URL</span>
              <GlassInput
                size="sm"
                value={baseUrl}
                onValueChange={(next) => setBaseUrl(next)}
                placeholder="https://api.deepseek.com/v1"
                aria-label="API Base URL"
                clearable={false}
                className="w-full"
              />
            </div>
            <div className="space-y-0.5">
              <span className="block px-1 text-xs text-muted-foreground">API Key</span>
              <GlassInput
                size="sm"
                type="password"
                value={apiKey}
                onValueChange={(next) => setApiKey(next)}
                placeholder={
                  hasApiKey ? `已保存（${apiKeyMasked}），留空表示不修改` : '请输入 API Key'
                }
                aria-label="API Key"
                clearable={false}
                className="w-full"
              />
            </div>
            <div className="space-y-0.5">
              <span className="block px-1 text-xs text-muted-foreground">模型名称</span>
              <GlassInput
                size="sm"
                value={modelName}
                onValueChange={(next) => setModelName(next)}
                placeholder="deepseek-chat"
                aria-label="模型名称"
                clearable={false}
                className="w-full"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <GlassButton
                type="button"
                size="sm"
                material="clear"
                className="text-foreground"
                onClick={() => void handleTestConnection()}
                disabled={testing}
              >
                {testing ? '测试中…' : '测试连通性'}
              </GlassButton>
              {testResult && (
                <span
                  className={`text-sm ${testResult.ok ? 'text-success' : 'text-destructive'}`}
                >
                  {testResult.text}
                </span>
              )}
            </div>
          </section>

          <div className="h-px bg-border/60" />

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">语音（TTS）</h3>
            <GlassSelect
              label="音色"
              value={ttsVoice}
              onValueChange={(next) => {
                if (next) setTtsVoice(next)
              }}
              options={TTS_VOICES.map((v) => ({ value: v.id, label: v.label }))}
              className="w-full"
            />
            <div className="flex items-center justify-between">
              <GlassSwitch
                key={eduMode}
                size="sm"
                label="自动语音朗读"
                checked={autoPlayAudio}
                onChange={setAutoPlayAudio}
                color={SKIN_ACCENT_HEX[eduMode]}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <GlassButton
                type="button"
                size="sm"
                material="clear"
                className="text-foreground"
                onClick={() => void handleTestTts()}
                disabled={testingTts}
              >
                {testingTts ? '合成中…' : '测试朗读'}
              </GlassButton>
              {ttsResult && (
                <span
                  className={`text-sm ${ttsResult.ok ? 'text-success' : 'text-destructive'}`}
                >
                  {ttsResult.text}
                </span>
              )}
            </div>
          </section>

          {error && <p className="px-1 text-sm text-destructive">{error}</p>}
        </div>

        <GlassDialogFooter>
          <GlassDialogClose onClick={onClose}>取消</GlassDialogClose>
          <GlassButton
            type="button"
            size="lg"
            material="tinted"
            className={`justify-center ${SKIN_ACCENT_CLASS[eduMode]}`}
            onClick={() => void handleSave()}
            disabled={saving}
          >
            {saving ? '保存中…' : '保存'}
          </GlassButton>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
