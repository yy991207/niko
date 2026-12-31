import { useEffect, useState, type ReactElement } from 'react'
import { AudioLines, Bot, Boxes, Brain, Palette, Plug, Search, Sparkles, UserRound, Wrench, type LucideIcon } from 'lucide-react'
import {
  DEFAULT_TTS_VOICE,
  TTS_VOICES,
  type SaveSettingsInput,
} from '@shared/schemas/settings.schema'
import type { AccountDTO } from '@shared/schemas/ipc'
import { useSettingsStore } from '../../stores/useSettingsStore'
import { playBase64Audio } from '../../utils/audio'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { Switch } from '../ui/switch'
import { ScrollArea } from '../ui/scroll-area'
import McpPanel from './McpPanel'
import AgentPanel from './AgentPanel'
import ModelPanel from './ModelPanel'
import ToolsPanel from './ToolsPanel'
import PluginsPanel from './PluginsPanel'
import SkillsPanel from './SkillsPanel'
import AppearancePanel from './AppearancePanel'

type SettingsTab = 'llm' | 'tts' | 'appearance' | 'agent' | 'tools' | 'plugins' | 'skills' | 'mcp' | 'account'

interface SettingsTabItem {
  value: SettingsTab
  label: string
  icon: LucideIcon
}

// 左侧分类栏分为「设置」与「功能」两组，组内顺序即展示顺序
const SETTINGS_GROUPS: { title: string; tabs: SettingsTabItem[] }[] = [
  {
    title: '设置',
    tabs: [
      { value: 'llm', label: '大模型', icon: Brain },
      { value: 'tts', label: '语音', icon: AudioLines },
      { value: 'appearance', label: '外观', icon: Palette },
      { value: 'account', label: '账户管理', icon: UserRound },
    ],
  },
  {
    title: '功能',
    tabs: [
      { value: 'agent', label: 'Agent', icon: Bot },
      { value: 'tools', label: '工具', icon: Wrench },
      { value: 'plugins', label: '插件配置', icon: Boxes },
      { value: 'skills', label: '技能配置', icon: Sparkles },
      { value: 'mcp', label: 'MCP 配置', icon: Plug },
    ],
  },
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

  // 左侧菜单选中的配置分类（右侧显示对应详情）
  const [tab, setTab] = useState<SettingsTab>('llm')
  const [search, setSearch] = useState('')
  const [speechRate, setSpeechRate] = useState(1.0)
  const [autoPlayAudio, setAutoPlayAudio] = useState(true)
  const [ttsVoice, setTtsVoice] = useState<string>(DEFAULT_TTS_VOICE)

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
    setSearch('')
    void loadSettings().then(() => {
      const s = useSettingsStore.getState().settings
      if (!s) return
      setSpeechRate(1.0)
      setAutoPlayAudio(s.autoPlayAudio)
      setTtsVoice(s.ttsVoice || DEFAULT_TTS_VOICE)
      setTtsResult(null)
      setError('')
    })
  }, [open, loadSettings])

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
    const input: SaveSettingsInput = {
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

  // 搜索按分类名称过滤，不区分大小写；无匹配时左侧给出空提示
  const keyword = search.trim().toLowerCase()
  const visibleGroups = SETTINGS_GROUPS.map((group) => ({
    ...group,
    tabs: group.tabs.filter((item) => item.label.toLowerCase().includes(keyword)),
  })).filter((group) => group.tabs.length > 0)

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose()
      }}
    >
      <DialogContent className="!h-[min(620px,calc(100vh-2rem))] !w-[min(900px,calc(100vw-2rem))] !max-w-none !gap-0 overflow-hidden !p-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)]">
        <DialogTitle className="sr-only">设置</DialogTitle>
        <DialogDescription className="sr-only">设置分类与各分类下的配置项</DialogDescription>

        <div className="flex h-full min-h-0 min-w-0 w-full">
          {/* 左侧分类栏：顶部搜索 + 分组标签 + 分类项 */}
          <aside className="flex w-[220px] shrink-0 flex-col border-r border-border bg-muted p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-8 rounded-lg border-transparent bg-accent pl-8 pr-2 text-[13px] placeholder:text-muted-foreground focus-visible:border-input focus-visible:bg-card"
                placeholder="搜索设置项"
                aria-label="搜索设置项"
              />
            </div>

            <ScrollArea className="min-h-0 flex-1" aria-label="设置分类">
              {visibleGroups.map((group) => (
                <div key={group.title}>
                  <div className="px-2 pb-1 pt-3 text-[11px] text-muted-foreground">{group.title}</div>
                  <div className="space-y-0.5">
                    {group.tabs.map((item) => {
                      const Icon = item.icon
                      const active = item.value === tab
                      return (
                        <button
                          key={item.value}
                          type="button"
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setTab(item.value)}
                          className={cn(
                            'flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] transition-colors',
                            active
                              ? 'bg-accent font-medium text-foreground'
                              : 'text-sidebar-foreground hover:bg-accent'
                          )}
                        >
                          <Icon
                            className={cn(
                              'h-4 w-4 shrink-0',
                              active ? 'text-foreground' : 'text-muted-foreground'
                            )}
                          />
                          <span className="truncate">{item.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
              {visibleGroups.length === 0 && (
                <div className="px-2 pt-2 text-[12px] text-muted-foreground">没有匹配的设置项</div>
              )}
            </ScrollArea>
          </aside>

          {/* 右侧内容区：每张卡片独立滚动 */}
          <ScrollArea className="min-h-0 min-w-0 flex-1 bg-card" viewportClassName="p-5 pr-10">
            {tab === 'llm' && <ModelPanel open={open} />}

            {tab === 'tts' && (
              <Card className="rounded-[14px] border-border">
                <div className="p-5 pb-3">
                  <h3 className="text-[14px] font-medium">语音</h3>
                  <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
                    设置回复朗读使用的音色与播放方式，保存后立即生效。
                  </p>
                </div>
                <div className="divide-y divide-border border-t border-border">
                  <div className="flex items-center justify-between gap-4 px-5 py-3">
                    <div className="min-w-0">
                      <div className="text-[13px]">音色</div>
                      <div className="mt-0.5 text-[12px] text-muted-foreground">
                        回复朗读时使用的声音
                      </div>
                    </div>
                    <Select
                      value={ttsVoice}
                      onValueChange={(next) => {
                        if (next) setTtsVoice(next)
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
                  </div>
                  <div className="flex items-center justify-between gap-4 px-5 py-3">
                    <div className="min-w-0">
                      <div className="text-[13px]">自动语音朗读</div>
                      <div className="mt-0.5 text-[12px] text-muted-foreground">
                        回复生成后自动播放语音
                      </div>
                    </div>
                    <Switch
                      checked={autoPlayAudio}
                      onCheckedChange={setAutoPlayAudio}
                      aria-label="自动语音朗读"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 px-5 py-3">
                    <div className="min-w-0">
                      <div className="text-[13px]">测试朗读</div>
                      {ttsResult ? (
                        <p
                          className={`mt-0.5 text-[12px] ${
                            ttsResult.ok ? 'text-success' : 'text-destructive'
                          }`}
                        >
                          {ttsResult.text}
                        </p>
                      ) : (
                        <div className="mt-0.5 text-[12px] text-muted-foreground">
                          试听当前音色与朗读速度
                        </div>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleTestTts()}
                      disabled={testingTts}
                    >
                      {testingTts ? '合成中…' : '测试朗读'}
                    </Button>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-3 border-t border-border px-5 py-3">
                  {error && <p className="mr-auto text-[12px] text-destructive">{error}</p>}
                  <Button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                  >
                    {saving ? '保存中…' : '保存'}
                  </Button>
                </div>
              </Card>
            )}

            {tab === 'appearance' && <AppearancePanel />}

            {tab === 'account' && (
              <Card className="rounded-[14px] border-border">
                <div className="p-5 pb-3">
                  <h3 className="text-[14px] font-medium">账户管理</h3>
                  <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
                    管理本机登录账号，新增或删除账号；删除账号会同时清理其本地数据。
                  </p>
                </div>
                {accounts.length === 0 ? (
                  <div className="border-t border-border px-5 py-3 text-[12px] text-muted-foreground">
                    暂无账号
                  </div>
                ) : (
                  <ul className="divide-y divide-border border-t border-border">
                    {accounts.map((item) => {
                      const isRoot = item.username === 'root'
                      const isCurrent = account?.id === item.id
                      const disabled = isRoot || isCurrent || accountBusy
                      return (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-4 px-5 py-3"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-[13px] font-medium">{item.username}</span>
                            {isCurrent && (
                              <span className="shrink-0 text-[11px] text-muted-foreground">
                                当前登录
                              </span>
                            )}
                            {isRoot && (
                              <span className="shrink-0 text-[11px] text-muted-foreground">
                                默认
                              </span>
                            )}
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="shrink-0 text-destructive"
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
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                )}
                <div className="border-t border-border px-5 py-3">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <Label
                        htmlFor="settings-new-username"
                        className="text-[12px] font-normal text-muted-foreground"
                      >
                        新账号用户名
                      </Label>
                      <Input
                        id="settings-new-username"
                        value={newUsername}
                        onChange={(event) => setNewUsername(event.target.value)}
                        placeholder="例如 student01"
                        aria-label="新账号用户名"
                        className="h-9 text-[13px]"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <Label
                        htmlFor="settings-new-password"
                        className="text-[12px] font-normal text-muted-foreground"
                      >
                        密码
                      </Label>
                      <Input
                        id="settings-new-password"
                        type="password"
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        placeholder="请输入密码"
                        aria-label="新账号密码"
                        className="h-9 text-[13px]"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="h-9"
                      onClick={() => void handleCreateAccount()}
                      disabled={accountBusy}
                    >
                      新增账号
                    </Button>
                  </div>
                  {accountMsg && (
                    <p
                      className={`mt-2 text-[12px] ${
                        accountMsg.ok ? 'text-success' : 'text-destructive'
                      }`}
                    >
                      {accountMsg.text}
                    </p>
                  )}
                </div>
              </Card>
            )}

            {tab === 'agent' && <AgentPanel open={open} />}
            {tab === 'tools' && <ToolsPanel open={open} />}
            {tab === 'plugins' && <PluginsPanel open={open} />}
            {tab === 'skills' && <SkillsPanel open={open} />}
            {tab === 'mcp' && <McpPanel open={open} />}
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  )
}
