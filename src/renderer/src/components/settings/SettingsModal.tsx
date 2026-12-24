import { useEffect, useState, type ReactElement } from 'react'
import {
  DEFAULT_TTS_VOICE,
  TTS_VOICES,
  type SaveSettingsInput,
} from '@shared/schemas/settings.schema'
import type { AccountDTO } from '@shared/schemas/ipc'
import { useSettingsStore } from '../../stores/useSettingsStore'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_CLASS, SKIN_ACCENT_HEX } from '../../lib/skins'
import { playBase64Audio } from '../../utils/audio'
import { GlassButton } from '../liquid-glass/glass-button'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../liquid-glass/glass-dialog'
import { GlassInput } from '../liquid-glass/glass-input'
import { GlassSelect } from '../liquid-glass/glass-select'
import { GlassTabs } from '../liquid-glass/glass-tabs'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'
import SkillsPanel from './SkillsPanel'
import McpPanel from './McpPanel'
import PromptPanel from './PromptPanel'
import AgentPanel from './AgentPanel'
import ToolsPanel from './ToolsPanel'

type SettingsTab = 'llm' | 'tts' | 'prompt' | 'agent' | 'tools' | 'skill' | 'mcp' | 'account'

const SETTINGS_TABS: { value: SettingsTab; label: string }[] = [
  { value: 'llm', label: '大模型' },
  { value: 'tts', label: '语音' },
  { value: 'prompt', label: '提示词' },
  { value: 'agent', label: 'Agent' },
  { value: 'tools', label: '工具' },
  { value: 'skill', label: 'Skill 配置' },
  { value: 'mcp', label: 'MCP 配置' },
  { value: 'account', label: '账户管理' },
]

interface Props {
  open: boolean
  onClose: () => void
  account?: AccountDTO | null
}

interface Feedback {
  ok: boolean
  text: string
}

export default function SettingsModal({ open, onClose, account = null }: Props): ReactElement | null {
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const saveSettings = useSettingsStore((s) => s.saveSettings)
  const eduMode = useEduMode((s) => s.mode)

  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  // 左侧菜单选中的配置分类（右侧显示对应详情）
  const [tab, setTab] = useState<SettingsTab>('llm')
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

  // 账户管理
  const [accounts, setAccounts] = useState<AccountDTO[]>([])
  const [newUsername, setNewUsername] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [accountBusy, setAccountBusy] = useState(false)
  const [accountMsg, setAccountMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const reloadAccounts = async (): Promise<void> => {
    try {
      setAccounts(await window.tutorApi.listAccounts())
    } catch {
      setAccounts([])
    }
  }

  const handleCreateAccount = async (): Promise<void> => {
    setAccountMsg(null)
    const name = newUsername.trim()
    if (!name) {
      setAccountMsg({ ok: false, text: '请填写新账号的用户名' })
      return
    }
    if (newPassword.length < 6) {
      setAccountMsg({ ok: false, text: '密码至少 6 位' })
      return
    }
    setAccountBusy(true)
    try {
      await window.tutorApi.createAccount({ username: name, password: newPassword })
      setNewUsername('')
      setNewPassword('')
      setAccountMsg({ ok: true, text: `已新增账号 ${name}` })
      await reloadAccounts()
    } catch (err) {
      const message = err instanceof Error ? err.message : '新增账号失败'
      const idx = message.lastIndexOf('Error: ')
      setAccountMsg({ ok: false, text: idx >= 0 ? message.slice(idx + 7) : message })
    } finally {
      setAccountBusy(false)
    }
  }

  const handleDeleteAccount = async (id: string, username: string): Promise<void> => {
    setAccountMsg(null)
    setAccountBusy(true)
    try {
      await window.tutorApi.deleteAccount(id)
      setAccountMsg({ ok: true, text: `已删除账号 ${username} 及其本地数据` })
      await reloadAccounts()
    } catch (err) {
      const message = err instanceof Error ? err.message : '删除账号失败'
      const idx = message.lastIndexOf('Error: ')
      setAccountMsg({ ok: false, text: idx >= 0 ? message.slice(idx + 7) : message })
    } finally {
      setAccountBusy(false)
    }
  }

  useEffect(() => {
    if (!open) return
    void reloadAccounts()
  }, [open])

  useEffect(() => {
    if (!open) return
    setTab('llm')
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
      <GlassDialogContent className="!h-[min(600px,calc(100vh-2rem))] !w-[min(880px,calc(100vw-2rem))] overflow-hidden">
        <GlassDialogTitle>设置</GlassDialogTitle>

        <div className="flex min-h-0 flex-1 gap-4">
          <GlassTabs
            aria-label="设置分类"
            orientation="vertical"
            size="md"
            value={tab}
            onValueChange={(next) => setTab(next as SettingsTab)}
            options={SETTINGS_TABS}
            className="w-[150px] shrink-0 self-start [&_button]:whitespace-nowrap"
          />
          <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-1 pb-1 pt-1">
          {tab === 'llm' && (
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
          )}

          {tab === 'tts' && (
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
          )}

          {tab === 'account' && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">账户管理</h3>
            <ul className="space-y-1.5">
              {accounts.map((item) => {
                const isRoot = item.username === 'root'
                const isCurrent = account?.id === item.id
                const disabled = isRoot || isCurrent || accountBusy
                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-2"
                  >
                    <span className="min-w-0 truncate text-[13px]">
                      {item.username}
                      {isCurrent && (
                        <span className="ml-2 text-xs text-muted-foreground">当前登录</span>
                      )}
                      {isRoot && <span className="ml-2 text-xs text-muted-foreground">默认</span>}
                    </span>
                    <GlassButton
                      type="button"
                      size="sm"
                      material="clear"
                      className="text-destructive"
                      onClick={() => void handleDeleteAccount(item.id, item.username)}
                      disabled={disabled}
                      title={
                        isRoot
                          ? '默认账号 root 不允许删除'
                          : isCurrent
                            ? '不能删除当前登录的账号'
                            : `删除账号 ${item.username}`
                      }
                    >
                      删除
                    </GlassButton>
                  </li>
                )
              })}
            </ul>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <span className="block px-1 text-xs text-muted-foreground">新账号用户名</span>
                <GlassInput
                  size="sm"
                  value={newUsername}
                  onValueChange={(next) => setNewUsername(next)}
                  placeholder="例如 student01"
                  aria-label="新账号用户名"
                  clearable={false}
                  className="w-full"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <span className="block px-1 text-xs text-muted-foreground">密码</span>
                <GlassInput
                  size="sm"
                  type="password"
                  value={newPassword}
                  onValueChange={(next) => setNewPassword(next)}
                  placeholder="请输入密码"
                  aria-label="新账号密码"
                  clearable={false}
                  className="w-full"
                />
              </div>
              <GlassButton
                type="button"
                size="sm"
                material="clear"
                className="text-foreground"
                onClick={() => void handleCreateAccount()}
                disabled={accountBusy}
              >
                新增账号
              </GlassButton>
            </div>
            {accountMsg && (
              <p className={`px-1 text-sm ${accountMsg.ok ? 'text-success' : 'text-destructive'}`}>
                {accountMsg.text}
              </p>
            )}
          </section>
          )}

          {tab === 'prompt' && <PromptPanel open={open} />}
          {tab === 'agent' && <AgentPanel open={open} />}
          {tab === 'tools' && <ToolsPanel open={open} />}
          {tab === 'skill' && <SkillsPanel open={open} />}
          {tab === 'mcp' && <McpPanel open={open} />}

          {(tab === 'llm' || tab === 'tts') && error && (
            <p className="px-1 text-sm text-destructive">{error}</p>
          )}
          </div>
        </div>

        <GlassDialogFooter>
          <GlassDialogClose onClick={onClose}>关闭</GlassDialogClose>
          {(tab === 'llm' || tab === 'tts') && (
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
          )}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
