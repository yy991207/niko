import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { AccountDTO } from '@shared/schemas/ipc'
import { Trash2 } from 'lucide-react'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { SettingsFeedback, SettingsRow, SettingsSection } from './SettingsLayout'
import ConfirmDialog from '../common/ConfirmDialog'

interface Props {
  account?: AccountDTO | null
}

// 设置页「账户管理」：列出本机账号，支持新增与删除（删除会清理该账号本地数据）
export default function AccountPanel({ account = null }: Props): ReactElement {
  const [accounts, setAccounts] = useState<AccountDTO[]>([])
  const [newUsername, setNewUsername] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // 删除账号的二次确认目标
  const [deleteTarget, setDeleteTarget] = useState<AccountDTO | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      setAccounts(await window.tutorApi.listAccounts())
    } catch {
      setAccounts([])
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  // 主进程抛回的 Error 文本只保留可读部分
  const errorText = (err: unknown, fallback: string): string => {
    const message = err instanceof Error ? err.message : fallback
    const idx = message.lastIndexOf('Error: ')
    return idx >= 0 ? message.slice(idx + 7) : message
  }

  const handleCreate = async (): Promise<void> => {
    setMsg(null)
    const name = newUsername.trim()
    if (!name) {
      setMsg({ ok: false, text: '请填写新账号的用户名' })
      return
    }
    if (name.length > 10) {
      setMsg({ ok: false, text: '用户名长度需为 1 到 10 个字' })
      return
    }
    if (newPassword.length < 6) {
      setMsg({ ok: false, text: '密码至少 6 位' })
      return
    }
    setBusy(true)
    try {
      await window.tutorApi.createAccount({ username: name, password: newPassword })
      setNewUsername('')
      setNewPassword('')
      setMsg({ ok: true, text: `已新增账号 ${name}` })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '新增账号失败') })
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (id: string, username: string): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      await window.tutorApi.deleteAccount(id)
      setMsg({ ok: true, text: `已删除账号 ${username} 及其本地数据` })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '删除账号失败') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <SettingsSection title="账户">
        {accounts.length === 0 && <SettingsRow title="暂无账号" />}
        {accounts.map((item) => {
          const isRoot = item.username === 'niko'
          const isCurrent = account?.id === item.id
          const disabled = isRoot || isCurrent || busy
          return (
            <SettingsRow
              key={item.id}
              title={item.username}
              description={isCurrent ? '当前登录' : isRoot ? '默认账号' : undefined}
              control={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                  onClick={() => setDeleteTarget(item)}
                  disabled={disabled}
                  aria-label={`删除账号 ${item.username}`}
                  title={
                    isRoot
                      ? '默认账号 niko 不允许删除'
                      : isCurrent
                        ? '不能删除当前登录的账号'
                        : `删除账号 ${item.username}`
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              }
            />
          )
        })}
      </SettingsSection>

      <SettingsSection title="新增账号">
        <SettingsRow
          title="新账号信息"
          description="用户名与密码，创建后可用该账号登录并独立保存数据"
        >
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <Input
              value={newUsername}
              onChange={(event) => setNewUsername(event.target.value)}
              placeholder="请输入用户名"
              maxLength={10}
              aria-label="新账号用户名"
              className="h-9 w-[200px] text-[13px]"
            />
            <Input
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="密码，至少 6 位"
              aria-label="新账号密码"
              className="h-9 w-[200px] text-[13px]"
            />
            <Button
              type="button"
              size="sm"
              className="h-9"
              onClick={() => void handleCreate()}
              disabled={busy}
            >
              新增账号
            </Button>
            <SettingsFeedback msg={msg} />
          </div>
        </SettingsRow>
      </SettingsSection>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null)
        }}
        title="删除这个账号？"
        description={deleteTarget ? `「${deleteTarget.username}」及其本地数据会一并删除。` : undefined}
        confirmText="删除"
        destructive
        onConfirm={() => {
          if (deleteTarget) void handleDelete(deleteTarget.id, deleteTarget.username)
        }}
      />
    </>
  )
}
