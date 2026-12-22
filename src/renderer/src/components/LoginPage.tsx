import { useState, type FormEvent, type ReactElement } from 'react'
import { GraduationCap, LogIn } from 'lucide-react'
import { useEduMode } from '../stores/useEduMode'
import { GlassButton } from './liquid-glass/glass-button'
import { GlassCard } from './liquid-glass/glass-card'
import { GlassInput } from './liquid-glass/glass-input'
import { useLessonStore } from '../stores/useLessonStore'
import type { AuthState } from '@shared/schemas/ipc'

interface Props {
  onLoggedIn: (state: AuthState) => void
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const idx = err.message.lastIndexOf('Error: ')
    return idx >= 0 ? err.message.slice(idx + 7) : err.message
  }
  return '登录失败，请重试'
}

// 登录页：未登录时先显示，登录成功后才进入主界面
export default function LoginPage({ onLoggedIn }: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (submitting) return
    setError('')
    if (!username.trim() || !password) {
      setError('请输入账号和密码')
      return
    }
    setSubmitting(true)
    try {
      const state = await window.tutorApi.login({ username: username.trim(), password })
      // 切换账号后清掉上一个账号在内存里的会话数据
      useLessonStore.getState().reset()
      onLoggedIn(state)
    } catch (err) {
      setError(extractErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      data-edu-mode={eduMode === 'family' || eduMode === 'personal' ? eduMode : 'apple'}
      className="relative z-10 flex h-screen items-center justify-center overflow-y-auto px-6 py-10"
    >
      <form onSubmit={handleSubmit} className="w-full max-w-[380px]">
        <GlassCard tint={0.88} blur={3} className="flex flex-col gap-4 rounded-[28px] p-7">
          <div className="flex flex-col items-center text-center">
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/15">
              <GraduationCap className="h-6 w-6" />
            </span>
            <h1 className="text-xl font-semibold tracking-tight">登录 AI 同步教辅伴学</h1>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
              登录后查看你自己的学习记录、产物与错题本
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">账号</span>
            <GlassInput
              size="md"
              value={username}
              onValueChange={(next) => setUsername(next)}
              placeholder="请输入账号"
              aria-label="账号"
              autoComplete="username"
              clearable={false}
              className="w-full"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">密码</span>
            <GlassInput
              size="md"
              type="password"
              value={password}
              onValueChange={(next) => setPassword(next)}
              placeholder="请输入密码"
              aria-label="密码"
              autoComplete="current-password"
              clearable={false}
              className="w-full"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/25 bg-destructive/[0.055] px-3 py-2 text-[13px] leading-relaxed text-destructive"
            >
              {error}
            </div>
          )}

          <GlassButton
            type="submit"
            size="md"
            material="tinted"
            className="w-full bg-primary text-primary-foreground"
            icon={<LogIn />}
            iconPosition="start"
            pull={false}
          >
            {submitting ? '正在登录…' : '登录'}
          </GlassButton>

          <p className="text-center text-[12px] text-muted-foreground">
            首次使用默认账号：root，密码：123456
          </p>
        </GlassCard>
      </form>
    </div>
  )
}
