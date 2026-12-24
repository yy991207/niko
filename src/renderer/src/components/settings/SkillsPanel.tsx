import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { Upload } from 'lucide-react'
import type { SkillConfigDTO } from '@shared/schemas/settings.schema'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { Switch } from '../ui/switch'

interface Props {
  open: boolean
}

// 把主进程抛回的 Error 文本整理成可读提示
function errorText(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : fallback
  const idx = message.lastIndexOf('Error: ')
  return idx >= 0 ? message.slice(idx + 7) : message
}

// 设置页「Skill 配置」：导入压缩包、启停与删除技能
export default function SkillsPanel({ open }: Props): ReactElement {
  const [skills, setSkills] = useState<SkillConfigDTO[]>([])
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      setSkills(await window.tutorApi.listSkills())
    } catch {
      setSkills([])
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setMsg(null)
    void reload()
  }, [open, reload])

  const handleImport = async (): Promise<void> => {
    setMsg(null)
    setImporting(true)
    try {
      const res = await window.tutorApi.importSkillZip()
      if (res.canceled || !res.skill) return
      setMsg({ ok: true, text: `已导入技能 ${res.skill.name}，下一次对话自动生效` })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '导入技能失败') })
    } finally {
      setImporting(false)
    }
  }

  const handleToggle = async (item: SkillConfigDTO): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      await window.tutorApi.saveSkill({ id: item.id, enabled: !item.enabled })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '切换启用状态失败') })
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (item: SkillConfigDTO): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      await window.tutorApi.deleteSkill(item.id)
      setMsg({ ok: true, text: `已删除技能 ${item.name}` })
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '删除技能失败') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="rounded-[14px] border-[#ececec]">
      <div className="flex items-start justify-between gap-4 p-5 pb-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-medium">Skill 配置</h3>
          <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
            管理已安装的技能包，启用后在下一次对话中生效。
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => void handleImport()}
          disabled={importing}
        >
          <Upload className="h-4 w-4" />
          {importing ? '导入中…' : '导入压缩包'}
        </Button>
      </div>

      <ul className="divide-y divide-[#f0f0f0] border-t border-[#f0f0f0]">
        {skills.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-[13px] font-medium">{item.name}</span>
                {item.builtin && (
                  <span className="shrink-0 text-[11px] text-muted-foreground">内置</span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                {item.fileCount} 个文件
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Switch
                checked={item.enabled}
                disabled={busy}
                onCheckedChange={() => void handleToggle(item)}
                aria-label={`启用技能 ${item.name}`}
              />
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="text-destructive"
                onClick={() => void handleDelete(item)}
                disabled={busy || item.builtin}
                title={item.builtin ? '内置技能不能删除，只能关闭' : `删除技能 ${item.name}`}
              >
                删除
              </Button>
            </div>
          </li>
        ))}
        {skills.length === 0 && (
          <li className="px-5 py-3 text-[12px] text-muted-foreground">
            暂无技能，点击右上角导入压缩包
          </li>
        )}
      </ul>

      {msg && (
        <div className="border-t border-[#f0f0f0] px-5 py-3">
          <p className={`text-[12px] ${msg.ok ? 'text-success' : 'text-destructive'}`}>
            {msg.text}
          </p>
        </div>
      )}
    </Card>
  )
}
