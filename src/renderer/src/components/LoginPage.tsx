import { useState, type FormEvent, type ReactElement } from 'react'
import { GraduationCap, LogIn } from 'lucide-react'
import type { AuthState } from '@shared/schemas/ipc'
import { useLessonStore } from '../stores/useLessonStore'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'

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
    <div className="flex min-h-screen items-center justify-center bg-muted px-6 py-10">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[380px] rounded-[16px] border border-border bg-card p-7 shadow-[0_2px_12px_rgba(0,0,0,0.04)]"
      >
        <div className="flex flex-col items-center text-center">
          <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-[12px] bg-primary text-primary-foreground">
            <GraduationCap className="h-5 w-5" />
          </span>
          <h1 className="text-[18px] font-semibold tracking-tight">登录 AI 同步教辅伴学</h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            登录后查看你自己的对话记录与产物
          </p>
        </div>

        <div className="mt-5 flex flex-col gap-1.5">
          <Label htmlFor="login-username" className="text-[13px]">
            账号
          </Label>
          <Input
            id="login-username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="请输入账号"
            autoComplete="username"
            className="h-10 rounded-[10px]"
          />
        </div>

        <div className="mt-3.5 flex flex-col gap-1.5">
          <Label htmlFor="login-password" className="text-[13px]">
            密码
          </Label>
          <Input
            id="login-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="请输入密码"
            autoComplete="current-password"
            className="h-10 rounded-[10px]"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3.5 rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-destructive"
          >
            {error}
          </div>
        )}

        <Button type="submit" disabled={submitting} className="mt-5 h-10 w-full">
          <LogIn className="h-4 w-4" />
          {submitting ? '正在登录…' : '登录'}
        </Button>

        <p className="mt-4 text-center text-[12px] text-muted-foreground">
          首次使用默认账号：root，密码：123456
        </p>
      </form>
    </div>
  )
}
