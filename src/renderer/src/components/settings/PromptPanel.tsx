import { useEffect, useState, type ReactElement } from 'react'
import { GlassButton } from '../liquid-glass/glass-button'
import { Textarea } from '../ui/textarea'

interface Props {
  open: boolean
}

export default function PromptPanel({ open }: Props): ReactElement {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!open) return
    setMsg(null)
    window.tutorApi
      .getSystemPrompt()
      .then((value) => setText(value))
      .catch(() => setText(''))
  }, [open])

  const save = async (value: string, okText: string): Promise<void> => {
    setMsg(null)
    setBusy(true)
    try {
      await window.tutorApi.saveSystemPrompt({ systemPrompt: value })
      setMsg({ ok: true, text: okText })
    } catch {
      setMsg({ ok: false, text: '保存失败，请重试' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">系统提示词</h3>
        <p className="px-1 text-xs text-muted-foreground">
          这里填写的内容会追加到每次模型调用的系统提示词末尾（内置教学规则、技能清单、工具说明之后），对所有场景生效。留空表示只用内置内容；保存后下一次对话生效。
        </p>
        <p className="px-1 text-xs text-muted-foreground">
          提示：教学规则写在技能目录（textbook-tutor-and-quiz、diagnostic-assessment、quiz-authoring、lecture）的 markdown 里，不在这里；修改提示词可能改变助手行为，请自行确认内容安全。
        </p>
      </div>

      <div className="space-y-0.5">
        <span className="block px-1 text-xs text-muted-foreground">自定义系统提示词（可留空）</span>
        <Textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="例如：学生给出本地学习资料路径时，可以调用工具读取后用于讲解。"
          aria-label="自定义系统提示词"
          rows={10}
          className="max-h-[300px] min-h-[220px] resize-none text-[13px] leading-relaxed"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <GlassButton
          type="button"
          size="sm"
          material="tinted"
          className="text-foreground"
          onClick={() => void save(text, '已保存，下一次对话生效')}
          disabled={busy}
        >
          {busy ? '保存中…' : '保存'}
        </GlassButton>
        <GlassButton
          type="button"
          size="sm"
          material="clear"
          className="text-foreground"
          onClick={() => {
            setText('')
            void save('', '已恢复默认（只用内置系统提示词）')
          }}
          disabled={busy}
        >
          恢复默认
        </GlassButton>
        {msg && (
          <span className={`text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.text}</span>
        )}
      </div>
    </section>
  )
}
