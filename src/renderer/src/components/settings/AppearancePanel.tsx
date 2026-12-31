import type { ReactElement } from 'react'
import { Check } from 'lucide-react'
import { useThemeStore, type ThemeMode } from '../../stores/useThemeStore'
import { cn } from '../../lib/utils'
import { Card } from '../ui/card'
import { Switch } from '../ui/switch'

// 可选肤色：白色 / 米色 / 黑色，色块仅用于示意
const SKINS: { value: ThemeMode; label: string; swatchClass: string }[] = [
  { value: 'light', label: '白色', swatchClass: 'bg-white border-border' },
  { value: 'beige', label: '米色', swatchClass: 'bg-[#f5efe3] border-[#e0d6c2]' },
  { value: 'dark', label: '黑色', swatchClass: 'bg-[#1f1f1f] border-[#4a4a4a]' },
]

// 外观设置：肤色切换 + 全局字体加粗
export default function AppearancePanel(): ReactElement {
  const theme = useThemeStore((s) => s.theme)
  const setTheme = useThemeStore((s) => s.setTheme)
  const bold = useThemeStore((s) => s.bold)
  const setBold = useThemeStore((s) => s.setBold)

  return (
    <div className="space-y-4">
      <Card className="rounded-[14px] border-border">
        <div className="p-5 pb-3">
          <h3 className="text-[14px] font-medium">肤色</h3>
          <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
            选择界面配色，点击后立即生效。
          </p>
        </div>
        <div className="flex flex-wrap gap-3 border-t border-border px-5 py-4">
          {SKINS.map((skin) => {
            const active = theme === skin.value
            return (
              <button
                key={skin.value}
                type="button"
                aria-pressed={active}
                onClick={() => setTheme(skin.value)}
                className={cn(
                  'flex w-[112px] flex-col gap-2 rounded-[12px] border p-2.5 text-left transition-colors',
                  active ? 'border-foreground/60 bg-accent' : 'border-border hover:bg-accent'
                )}
              >
                <span
                  className={cn('relative block h-12 w-full rounded-[8px] border', skin.swatchClass)}
                >
                  {active && (
                    <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-foreground text-background">
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                </span>
                <span className="text-[13px]">{skin.label}</span>
              </button>
            )
          })}
        </div>
      </Card>

      <Card className="rounded-[14px] border-border">
        <div className="flex items-center justify-between gap-4 p-5">
          <div className="min-w-0">
            <div className="text-[13px]">字体加粗</div>
            <div className="mt-0.5 text-[12px] text-muted-foreground">全局文字加粗显示</div>
          </div>
          <Switch checked={bold} onCheckedChange={setBold} aria-label="字体加粗" />
        </div>
      </Card>
    </div>
  )
}
