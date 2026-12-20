import { useEffect, useState, type ReactElement } from 'react'
import {
  DEFAULT_TTS_VOICE,
  TTS_VOICES,
  type SaveSettingsInput,
} from '@shared/schemas/settings.schema'
import { useSettingsStore } from '../../stores/useSettingsStore'
import { playBase64Audio } from '../../utils/audio'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Slider } from '../ui/slider'
import { Switch } from '../ui/switch'
import { Separator } from '../ui/separator'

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
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose()
      }}
    >
      <DialogContent className="max-h-[88vh] max-w-[560px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>设置</DialogTitle>
          <DialogDescription>配置大模型与语音参数，配置保存在本机。</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">大模型（LLM）</h3>
            <div className="space-y-1.5">
              <Label htmlFor="baseUrl" className="text-xs text-muted-foreground">
                API Base URL
              </Label>
              <Input
                id="baseUrl"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.deepseek.com/v1"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="apiKey" className="text-xs text-muted-foreground">
                API Key
              </Label>
              <Input
                id="apiKey"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  hasApiKey ? `已保存（${apiKeyMasked}），留空表示不修改` : '请输入 API Key'
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="modelName" className="text-xs text-muted-foreground">
                模型名称
              </Label>
              <Input
                id="modelName"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="deepseek-chat"
              />
            </div>
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleTestConnection()}
                disabled={testing}
              >
                {testing ? '测试中…' : '测试连通性'}
              </Button>
              {testResult && (
                <span
                  className={`text-sm ${testResult.ok ? 'text-emerald-600' : 'text-destructive'}`}
                >
                  {testResult.text}
                </span>
              )}
            </div>
          </section>

          <Separator />

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">语音（TTS）</h3>
            <div className="space-y-1.5">
              <Label htmlFor="ttsVoice" className="text-xs text-muted-foreground">
                音色
              </Label>
              <Select value={ttsVoice} onValueChange={setTtsVoice}>
                <SelectTrigger id="ttsVoice">
                  <SelectValue placeholder="选择音色" />
                </SelectTrigger>
                <SelectContent>
                  {TTS_VOICES.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="speechRate" className="text-xs text-muted-foreground">
                语速：{speechRate.toFixed(1)}x
              </Label>
              <Slider
                id="speechRate"
                min={0.8}
                max={1.5}
                step={0.1}
                value={[speechRate]}
                onValueChange={(values) => setSpeechRate(values[0])}
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="autoPlayAudio" className="text-sm font-normal">
                自动语音朗读
              </Label>
              <Switch
                id="autoPlayAudio"
                checked={autoPlayAudio}
                onCheckedChange={setAutoPlayAudio}
              />
            </div>
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleTestTts()}
                disabled={testingTts}
              >
                {testingTts ? '合成中…' : '测试朗读'}
              </Button>
              {ttsResult && (
                <span
                  className={`text-sm ${ttsResult.ok ? 'text-emerald-600' : 'text-destructive'}`}
                >
                  {ttsResult.text}
                </span>
              )}
            </div>
          </section>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
