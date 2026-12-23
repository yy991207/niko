import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { SkillConfigDTO } from '@shared/schemas/settings.schema'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_HEX } from '../../lib/skins'
import { GlassButton } from '../liquid-glass/glass-button'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'

interface Props {
  open: boolean
}

// 把主进程抛回的 Error 文本整理成可读提示
function errorText(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : fallback
  const idx = message.lastIndexOf('Error: ')
  return idx >= 0 ? message.slice(idx + 7) : message
}

export default function SkillsPanel({ open }: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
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
      await window.tutorApi.saveSkill({
        id: item.id,
        name: item.name,
        dirPath: item.dirPath,
        enabled: !item.enabled,
      })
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
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Skill 配置</h3>
      </div>

      <ul className="space-y-1.5">
        {skills.map((item) => (
          <li
            key={item.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">
                {item.name}
                {item.builtin && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">内置</span>
                )}
              </div>
              <div className="truncate text-xs text-muted-foreground" title={item.dirPath}>
                {item.dirPath}
              </div>
            </div>
            <GlassSwitch
              key={`${item.id}-${eduMode}`}
              size="sm"
              label=""
              checked={item.enabled}
              disabled={busy}
              onChange={() => void handleToggle(item)}
              color={SKIN_ACCENT_HEX[eduMode]}
            />
            <GlassButton
              type="button"
              size="sm"
              material="clear"
              className="text-destructive"
              onClick={() => void handleDelete(item)}
              disabled={busy || item.builtin}
              title={item.builtin ? '内置技能不能删除，只能关闭' : `删除技能 ${item.name}`}
            >
              删除
            </GlassButton>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <GlassButton
          type="button"
          size="sm"
          material="tinted"
          className="text-foreground"
          onClick={() => void handleImport()}
          disabled={importing}
        >
          {importing ? '导入中…' : '导入压缩包'}
        </GlassButton>
        {msg && (
          <span className={`text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.text}</span>
        )}
      </div>
    </section>
  )
}
