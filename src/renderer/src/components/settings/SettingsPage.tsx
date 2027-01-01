import { useEffect, useState, type ReactElement } from 'react'
import {
  ArrowLeft,
  AudioLines,
  Bot,
  Boxes,
  Brain,
  Palette,
  Plug,
  Search,
  Sparkles,
  UserRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { AccountDTO } from '@shared/schemas/ipc'
import { cn, isMacPlatform } from '../../lib/utils'
import { readSidebarWidth } from '../../lib/sidebarWidth'
import { useThemeStore } from '../../stores/useThemeStore'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { ScrollArea } from '../ui/scroll-area'
import AccountPanel from './AccountPanel'
import AgentPanel from './AgentPanel'
import AppearancePanel from './AppearancePanel'
import McpPanel from './McpPanel'
import ModelPanel from './ModelPanel'
import PluginsPanel from './PluginsPanel'
import SkillsPanel from './SkillsPanel'
import ToolsPanel from './ToolsPanel'
import TtsPanel from './TtsPanel'

type SettingsTab =
  | 'llm'
  | 'tts'
  | 'appearance'
  | 'account'
  | 'agent'
  | 'tools'
  | 'plugins'
  | 'skills'
  | 'mcp'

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
  onClose: () => void
  account?: AccountDTO | null
}

// 设置页：整窗两栏布局，左侧分类导航（返回应用 / 搜索 / 分组导航），右侧为当前分类内容
export default function SettingsPage({ onClose, account }: Props): ReactElement {
  const [tab, setTab] = useState<SettingsTab>('llm')
  // 设置页左侧分类栏宽度与主界面左侧栏共用同一持久化宽度，避免打开/关闭设置页宽度跳变
  const [sidebarWidth] = useState<number>(() => readSidebarWidth())
  // 侧栏磨砂开关：决定设置页左侧栏是否使用毛玻璃风格
  const sidebarGlassEnabled = useThemeStore((s) => s.sidebarGlassEnabled)
  const [query, setQuery] = useState('')

  // Esc 关闭设置页；子级对话框已处理时不再响应
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const keyword = query.trim().toLowerCase()
  const groups = SETTINGS_GROUPS.map((group) => ({
    title: group.title,
    tabs: group.tabs.filter((item) => item.label.toLowerCase().includes(keyword)),
  }))
  const hasMatch = groups.some((group) => group.tabs.length > 0)

  return (
    // macOS 窗口为透明以透出 vibrancy，设置页根节点不能铺底色；侧栏同样用毛玻璃，右侧内容区保持不透明
    <div
      className={cn(
        'app-shell flex h-screen w-screen overflow-hidden text-foreground',
        isMacPlatform ? 'bg-transparent' : 'bg-background',
      )}
    >
      <aside
        className={cn(
          'app-settings-sidebar flex shrink-0 flex-col border-r border-border/70',
          isMacPlatform && sidebarGlassEnabled ? 'glass-sidebar' : 'bg-sidebar',
        )}
        style={{ width: sidebarWidth }}
      >
        {/* 顶部留白区可拖拽窗口，避让系统红绿灯按钮 */}
        <div className="h-12 shrink-0 [-webkit-app-region:drag]" />
        <div className="px-3 pb-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-full justify-start gap-2 px-2 text-[13px]"
            onClick={onClose}
          >
            <ArrowLeft className="h-4 w-4" />
            返回应用
          </Button>
        </div>
        <div className="px-3 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索设置"
              aria-label="搜索设置"
              maxLength={40}
              className="h-8 pl-8 text-[13px]"
            />
          </div>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <nav className="px-3 pb-4">
            {groups.map((group) =>
              group.tabs.length === 0 ? null : (
                <div key={group.title} className="mb-4 last:mb-0">
                  <div className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">
                    {group.title}
                  </div>
                  <ul className="space-y-0.5">
                    {group.tabs.map((item) => {
                      const active = item.value === tab
                      return (
                        <li key={item.value}>
                          <button
                            type="button"
                            onClick={() => setTab(item.value)}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                              'flex h-8 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[13px] transition-colors',
                              active
                                ? 'bg-accent font-medium text-foreground shadow-sm'
                                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                            )}
                          >
                            <item.icon className="h-4 w-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )
            )}
            {!hasMatch && (
              <p className="px-2 py-2 text-[12px] text-muted-foreground">没有匹配的设置项</p>
            )}
          </nav>
        </ScrollArea>
      </aside>

      <main className="app-content-panel app-settings-content flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <div className="h-12 shrink-0 [-webkit-app-region:drag]" />
        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto w-full max-w-[720px] px-10 pb-16 pt-2">
            {tab === 'llm' && <ModelPanel />}
            {tab === 'tts' && <TtsPanel />}
            {tab === 'appearance' && <AppearancePanel />}
            {tab === 'account' && <AccountPanel account={account} />}
            {tab === 'agent' && <AgentPanel />}
            {tab === 'tools' && <ToolsPanel />}
            {tab === 'plugins' && <PluginsPanel />}
            {tab === 'skills' && <SkillsPanel />}
            {tab === 'mcp' && <McpPanel />}
          </div>
        </ScrollArea>
      </main>
    </div>
  )
}
