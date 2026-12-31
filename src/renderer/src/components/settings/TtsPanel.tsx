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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { Switch } from '../ui/switch'
import { SettingsFeedback, SettingsRow, SettingsSection } from './SettingsLayout'

// 回复朗读固定语速：界面不暴露语速调节，保存时保持 1.0
const SPEECH_RATE = 1.0

// 设置页「语音」：音色、自动朗读与试听，任一项改动即保存生效
export default function TtsPanel(): ReactElement {
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const saveSettings = useSettingsStore((s) => s.saveSettings)

  const [autoPlayAudio, setAutoPlayAudio] = useState(true)
  const [ttsVoice, setTtsVoice] = useState<string>(DEFAULT_TTS_VOICE)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    void loadSettings().then(() => {
      const s = useSettingsStore.getState().settings
      if (!s) return
      setAutoPlayAudio(s.autoPlayAudio)
      setTtsVoice(s.ttsVoice || DEFAULT_TTS_VOICE)
    })
  }, [loadSettings])

  // 即时保存：把当前音色与自动朗读组合成完整设置写回
  const persist = async (next: { ttsVoice?: string; autoPlayAudio?: boolean }): Promise<void> => {
    setMsg(null)
    const input: SaveSettingsInput = {
      speechRate: SPEECH_RATE,
      autoPlayAudio: next.autoPlayAudio ?? autoPlayAudio,
      ttsVoice: next.ttsVoice ?? ttsVoice,
    }
    try {
      await saveSettings(input)
    } catch {
      setMsg({ ok: false, text: '保存失败，请重试' })
    }
  }

  const handleTest = async (): Promise<void> => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await window.tutorApi.testTts({ voice: ttsVoice, rate: SPEECH_RATE })
      setTestResult({ ok: res.ok, text: res.message })
      if (res.ok && res.audio) {
        playBase64Audio(res.audio.data_base64, res.audio.mime_type)
      }
    } catch {
      setTestResult({ ok: false, text: '语音测试失败，请稍后重试' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <SettingsSection title="语音">
      <SettingsRow
        title="音色"
        description="回复朗读时使用的声音"
        control={
          <Select
            value={ttsVoice}
            onValueChange={(next) => {
              if (!next) return
              setTtsVoice(next)
              void persist({ ttsVoice: next })
            }}
          >
            <SelectTrigger className="h-9 w-[220px] shrink-0" aria-label="音色">
              <SelectValue placeholder="选择音色" />
            </SelectTrigger>
            <SelectContent>
              {TTS_VOICES.map((voice) => (
                <SelectItem key={voice.id} value={voice.id}>
                  {voice.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      <SettingsRow
        title="自动语音朗读"
        description="回复生成后自动播放语音"
        control={
          <Switch
            checked={autoPlayAudio}
            onCheckedChange={(checked) => {
              setAutoPlayAudio(checked)
              void persist({ autoPlayAudio: checked })
            }}
            aria-label="自动语音朗读"
          />
        }
      />
      <SettingsRow
        title="测试朗读"
        description={
          testResult ? <SettingsFeedback msg={testResult} /> : '试听当前音色与朗读速度'
        }
        control={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleTest()}
            disabled={testing}
          >
            {testing ? '合成中…' : '测试朗读'}
          </Button>
        }
      />
      {msg && (
        <SettingsRow title="保存提示" description={<SettingsFeedback msg={msg} />} />
      )}
    </SettingsSection>
  )
}
