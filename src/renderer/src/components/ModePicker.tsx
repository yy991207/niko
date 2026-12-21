import type { ReactElement } from 'react'
import { ArrowRight, GraduationCap, Home, User } from 'lucide-react'
import { useEduMode } from '../stores/useEduMode'

// 首次进入的教育模式选择页：点一下卡片即进入并记住选择
export default function ModePicker(): ReactElement {
  const setMode = useEduMode((s) => s.setMode)

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-10">
      <div className="mb-8 flex flex-col items-center text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/15">
          <GraduationCap className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">你打算怎么用 AI 同步教辅？</h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          选一种学习场景，界面会按它调整风格，之后随时可以在顶部切换。
        </p>
      </div>

      <div className="grid w-full max-w-[720px] gap-4 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setMode('family')}
          className="group flex flex-col rounded-2xl border border-[hsl(38_25%_84%)] bg-[hsl(44_60%_99%)] p-6 text-left shadow-[0_1px_2px_hsl(30_20%_15%/0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[hsl(167_50%_27%/0.45)] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(167_50%_34%)] focus-visible:ring-offset-2"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[hsl(167_50%_27%/0.1)] text-[hsl(167_50%_27%)]">
            <Home className="h-5 w-5" />
          </span>
          <span className="mt-4 text-base font-semibold text-[hsl(30_20%_15%)]">家庭教育</span>
          <span className="mt-1 text-xs text-[hsl(32_10%_43%)]">中小学生 · 家长陪学</span>
          <span className="mt-3 text-[13px] leading-relaxed text-[hsl(30_20%_25%)]">
            家长陪孩子同步学，或孩子自己用。暖纸配色、宽松排版，久看不累。
          </span>
          <span className="mt-5 flex items-center gap-1.5">
            <span className="h-3.5 w-3.5 rounded-full bg-[#F8F5EE] ring-1 ring-black/10" />
            <span className="h-3.5 w-3.5 rounded-full bg-[#226C5B]" />
            <span className="h-3.5 w-3.5 rounded-full bg-[#D98E1F]" />
            <span className="ml-1.5 text-[11px] text-[hsl(32_10%_48%)]">暖纸 · 松墨绿</span>
          </span>
          <span className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-[hsl(167_50%_27%)]">
            使用家庭教育
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMode('personal')}
          className="group flex flex-col rounded-xl border border-[hsl(214_18%_85%)] bg-white p-6 text-left shadow-[0_1px_2px_hsl(215_30%_14%/0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[hsl(215_56%_27%/0.45)] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(215_56%_34%)] focus-visible:ring-offset-2"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[hsl(215_56%_27%/0.09)] text-[hsl(215_56%_27%)]">
            <User className="h-5 w-5" />
          </span>
          <span className="mt-4 text-base font-semibold text-[hsl(215_30%_14%)]">个人教育</span>
          <span className="mt-1 text-xs text-[hsl(215_12%_44%)]">成人自学 · 备考提升</span>
          <span className="mt-3 text-[13px] leading-relaxed text-[hsl(215_22%_24%)]">
            面向成人自学与备考。冷灰工作台、紧凑排版，重点信息更集中。
          </span>
          <span className="mt-5 flex items-center gap-1.5">
            <span className="h-3.5 w-3.5 rounded-full bg-[#F2F5F8] ring-1 ring-black/10" />
            <span className="h-3.5 w-3.5 rounded-full bg-[#1E3E68]" />
            <span className="h-3.5 w-3.5 rounded-full bg-[#2E7DA5]" />
            <span className="ml-1.5 text-[11px] text-[hsl(215_12%_48%)]">冷灰 · 墨蓝</span>
          </span>
          <span className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-[hsl(215_56%_27%)]">
            使用个人教育
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
        </button>
      </div>

      <p className="mt-6 text-xs text-muted-foreground">
        两种模式功能一致、课程内容相同，只是界面风格与文案不同。
      </p>
    </div>
  )
}
