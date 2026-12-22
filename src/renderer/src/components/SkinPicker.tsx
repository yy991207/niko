import { useState, type ReactElement } from 'react'
import { Palette } from 'lucide-react'
import { useEduMode } from '../stores/useEduMode'
import { SKINS } from '../lib/skins'
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuGroup,
  GlassMenuLabel,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuTrigger,
} from './liquid-glass/glass-menu'

// 顶栏皮肤切换：一个玻璃图标按钮，点开是三套皮肤的玻璃菜单
export default function SkinPicker(): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
  const setMode = useEduMode((s) => s.setMode)
  const [open, setOpen] = useState(false)

  return (
    <div title="皮肤风格">
      <GlassMenu open={open} onOpenChange={setOpen}>
        <GlassMenuTrigger aria-label="皮肤风格" className="!h-10 !w-10 !px-0">
          <Palette />
        </GlassMenuTrigger>
        <GlassMenuContent align="end" side="bottom" className="w-64">
          <GlassMenuGroup>
            <GlassMenuLabel>皮肤风格</GlassMenuLabel>
            <GlassMenuRadioGroup
              value={eduMode}
              onValueChange={(next) => {
                if (next === 'family' || next === 'personal' || next === 'apple') {
                  setMode(next)
                }
                setOpen(false)
              }}
            >
              {SKINS.map((skin) => (
                <GlassMenuRadioItem
                  key={skin.value}
                  value={skin.value}
                  className="!h-auto items-center py-2.5"
                >
                  <span className="flex shrink-0 -space-x-1">
                    {skin.swatches.map((color) => (
                      <span
                        key={color}
                        className="h-4 w-4 rounded-full ring-1 ring-black/10"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[13px] font-semibold leading-5">{skin.label}</span>
                    <span className="text-[11px] font-normal leading-4 opacity-60">
                      {skin.tagline}
                    </span>
                  </span>
                </GlassMenuRadioItem>
              ))}
            </GlassMenuRadioGroup>
          </GlassMenuGroup>
        </GlassMenuContent>
      </GlassMenu>
    </div>
  )
}
