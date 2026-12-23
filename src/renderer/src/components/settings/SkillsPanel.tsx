import { useCallback, useEffect, useState, type ReactElement } from 'react'
import type { SkillConfigDTO } from '@shared/schemas/settings.schema'
import { useEduMode } from '../../stores/useEduMode'
import { SKIN_ACCENT_HEX } from '../../lib/skins'
import { GlassButton } from '../liquid-glass/glass-button'
import { GlassInput } from '../liquid-glass/glass-input'
import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'

interface Props {
  open: boolean
}

interface FormState {
  id: string | null
  name: string
  dirPath: string
  enabled: boolean
}

const EMPTY_FORM: FormState = { id: null, name: '', dirPath: '', enabled: true }

// 把主进程抛回的 Error 文本整理成可读提示
function errorText(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : fallback
  const idx = message.lastIndexOf('Error: ')
  return idx >= 0 ? message.slice(idx + 7) : message
}

export default function SkillsPanel({ open }: Props): ReactElement {
  const eduMode = useEduMode((s) => s.mode)
  const [skills, setSkills] = useState<SkillConfigDTO[]>([])
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [busy, setBusy] = useState(false)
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
    setForm(EMPTY_FORM)
    setMsg(null)
    void reload()
  }, [open, reload])

  const startEdit = (item: SkillConfigDTO): void => {
    setMsg(null)
    setForm({ id: item.id, name: item.name, dirPath: item.dirPath, enabled: item.enabled })
  }

  const handleSave = async (): Promise<void> => {
    setMsg(null)
    const name = form.name.trim() || form.dirPath.trim().split(/[\\/]/).filter(Boolean).pop() || ''
    if (!name) {
      setMsg({ ok: false, text: '请填写技能名称' })
      return
    }
    if (!form.dirPath.trim()) {
      setMsg({ ok: false, text: '请填写技能目录（包含 SKILL.md 的文件夹）' })
      return
    }
    setBusy(true)
    try {
      await window.tutorApi.saveSkill({
        id: form.id ?? undefined,
        name,
        dirPath: form.dirPath.trim(),
        enabled: form.enabled,
      })
      setMsg({ ok: true, text: form.id ? `已更新技能 ${name}，下一次对话自动生效` : `已添加技能 ${name}，下一次对话自动生效` })
      setForm(EMPTY_FORM)
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: errorText(err, '保存技能失败') })
    } finally {
      setBusy(false)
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
      if (form.id === item.id) setForm(EMPTY_FORM)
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
        <p className="px-1 text-xs text-muted-foreground">
          填写本机技能目录（文件夹内必须有 SKILL.md）。保存后下一次对话自动加载；教学内置的 3 个技能始终可用。
        </p>
      </div>

      <ul className="space-y-1.5">
        {skills.length === 0 && (
          <li className="rounded-xl border border-dashed border-border/60 px-3 py-3 text-[13px] text-muted-foreground">
            还没有配置技能，在下方填写目录添加。
          </li>
        )}
        {skills.map((item) => (
          <li
            key={item.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-card/60 px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">{item.name}</div>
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
              className="text-foreground"
              onClick={() => startEdit(item)}
              disabled={busy}
            >
              编辑
            </GlassButton>
            <GlassButton
              type="button"
              size="sm"
              material="clear"
              className="text-destructive"
              onClick={() => void handleDelete(item)}
              disabled={busy}
            >
              删除
            </GlassButton>
          </li>
        ))}
      </ul>

      <div className="space-y-2 rounded-xl border border-border/60 bg-card/40 p-3">
        <div className="text-[13px] font-medium">{form.id ? '编辑技能' : '添加技能'}</div>
        <div className="space-y-0.5">
          <span className="block px-1 text-xs text-muted-foreground">技能名称</span>
          <GlassInput
            size="sm"
            value={form.name}
            onValueChange={(next) => setForm((prev) => ({ ...prev, name: next }))}
            placeholder="例如 pdf-tools（留空则取目录名）"
            aria-label="技能名称"
            clearable={false}
            className="w-full"
          />
        </div>
        <div className="space-y-0.5">
          <span className="block px-1 text-xs text-muted-foreground">技能目录</span>
          <GlassInput
            size="sm"
            value={form.dirPath}
            onValueChange={(next) => setForm((prev) => ({ ...prev, dirPath: next }))}
            placeholder="例如 D:\\skills\\pdf-tools"
            aria-label="技能目录"
            clearable={false}
            className="w-full"
          />
        </div>
        <div className="flex items-center justify-between">
          <GlassSwitch
            key={`form-${eduMode}`}
            size="sm"
            label="启用"
            checked={form.enabled}
            onChange={(next) => setForm((prev) => ({ ...prev, enabled: next }))}
            color={SKIN_ACCENT_HEX[eduMode]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            type="button"
            size="sm"
            material="tinted"
            className="text-foreground"
            onClick={() => void handleSave()}
            disabled={busy}
          >
            {form.id ? '保存修改' : '添加技能'}
          </GlassButton>
          {form.id && (
            <GlassButton
              type="button"
              size="sm"
              material="clear"
              className="text-foreground"
              onClick={() => setForm(EMPTY_FORM)}
              disabled={busy}
            >
              取消编辑
            </GlassButton>
          )}
          {msg && (
            <span className={`text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.text}</span>
          )}
        </div>
      </div>
    </section>
  )
}
