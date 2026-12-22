import type { ReactElement } from 'react'
import { ArrowRight, GraduationCap, Home, Sparkles, User } from 'lucide-react'
import { useEduMode, type EduMode } from '../stores/useEduMode'
import { SKINS } from '../lib/skins'
import { GlassButton } from './liquid-glass/glass-button'
import { GlassCard } from './liquid-glass/glass-card'

const SKIN_ICONS: Record<EduMode, ReactElement> = {
  family: <Home className="h-5 w-5" />,
  personal: <User className="h-5 w-5" />,
  apple: <Sparkles className="h-5 w-5" />,
}

// 首次进入的风格选择页：三张大玻璃卡片，点按钮进入并记住选择
export default function ModePicker(): ReactElement {
  const setMode = useEduMode((s) => s.setMode)

  return (
    <div
      data-edu-mode="apple"
      className="relative z-10 flex h-screen flex-col items-center justify-center overflow-y-auto px-6 py-10"
    >
      <div className="mb-8 flex flex-col items-center text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/15">
          <GraduationCap className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">选一个你喜欢的界面风格</h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          三套风格功能一致，之后随时可以点顶栏的调色盘图标切换。
        </p>
      </div>

      <div className="grid w-full max-w-[1060px] gap-4 md:grid-cols-3">
        {SKINS.map((skin) => (
          <div key={skin.value} className="relative isolate">
            <GlassCard
              tint={0.86}
              blur={3}
              className="flex h-full flex-col rounded-[28px] p-6 text-left"
            >
              <span
                className="flex h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: `${skin.accentHex}1f`, color: skin.accentHex }}
              >
                {SKIN_ICONS[skin.value]}
              </span>
              <span className="mt-4 text-base font-semibold text-foreground">{skin.label}</span>
              <span className="mt-1 text-xs text-muted-foreground">{skin.tagline}</span>
              <span className="mt-3 flex-1 text-[13px] leading-relaxed text-foreground/80">
                {skin.description}
              </span>
              <span className="mt-5 flex items-center gap-1.5">
                {skin.swatches.map((color) => (
                  <span
                    key={color}
                    className="h-3.5 w-3.5 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: color }}
                  />
                ))}
                <span className="ml-1.5 text-[11px] text-muted-foreground">{skin.swatchLabel}</span>
              </span>
              <GlassButton
                size="md"
                material="tinted"
                className={`mt-5 w-full justify-center ${skin.accentClass}`}
                icon={<ArrowRight />}
                onClick={() => setMode(skin.value)}
              >
                {skin.buttonLabel}
              </GlassButton>
            </GlassCard>
          </div>
        ))}
      </div>

      <p className="mt-6 text-xs text-muted-foreground">
        课程内容与教学方式完全一致，皮肤只改变界面风格与文案。
      </p>
    </div>
  )
}
