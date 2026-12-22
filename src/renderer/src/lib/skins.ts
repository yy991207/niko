import type { EduMode } from '../stores/useEduMode'

export interface SkinMeta {
  value: EduMode
  label: string
  tagline: string
  description: string
  swatches: [string, string, string]
  swatchLabel: string
  accentHex: string
  accentClass: string
  buttonLabel: string
}

// 三套皮肤的统一配置：模式选择页、皮肤切换菜单与玻璃控件取色共用
export const SKINS: SkinMeta[] = [
  {
    value: 'family',
    label: '家庭教育',
    tagline: '中小学生 · 家长陪学',
    description: '家长陪孩子同步学，或孩子自己用。暖纸配色、宽松排版，久看不累。',
    swatches: ['#F8F5EE', '#226C5B', '#D98E1F'],
    swatchLabel: '暖纸 · 松墨绿',
    accentHex: '#226758',
    accentClass: 'bg-[#226758] text-white',
    buttonLabel: '使用家庭教育',
  },
  {
    value: 'personal',
    label: '个人教育',
    tagline: '成人自学 · 备考提升',
    description: '面向成人自学与备考。冷灰工作台、紧凑排版，重点信息更集中。',
    swatches: ['#F2F5F8', '#1E3E68', '#2E7DA5'],
    swatchLabel: '冷灰 · 墨蓝',
    accentHex: '#1e3e6b',
    accentClass: 'bg-[#1e3e6b] text-white',
    buttonLabel: '使用个人教育',
  },
  {
    value: 'apple',
    label: 'Apple 风格',
    tagline: '清透玻璃 · 系统蓝',
    description: '喜欢轻快通透的 Apple 风格？液态玻璃控件、系统蓝点缀和大圆角，让学习更轻盈。',
    swatches: ['#FFFFFF', '#0071E3', '#1D1D1F'],
    swatchLabel: '白 · 系统蓝 · 黑',
    accentHex: '#0071e3',
    accentClass: 'bg-[#0071e3] text-white',
    buttonLabel: '使用 Apple 风格',
  },
]

// 供 Liquid Glass 组件（如 Switch 的 color 属性）与显式色值类使用的主题主色
// 从 SKINS 派生，避免颜色值重复维护；对应 index.css 中三套皮肤（apple 为 Apple 系统蓝）
function pickByMode<T>(pick: (skin: SkinMeta) => T): Record<EduMode, T> {
  return SKINS.reduce(
    (acc, skin) => ({ ...acc, [skin.value]: pick(skin) }),
    {} as Record<EduMode, T>
  )
}

export const SKIN_ACCENT_HEX = pickByMode((skin) => skin.accentHex)

export const SKIN_ACCENT_CLASS = pickByMode((skin) => skin.accentClass)

export function getSkin(mode: EduMode): SkinMeta {
  return SKINS.find((skin) => skin.value === mode) ?? SKINS[0]
}
