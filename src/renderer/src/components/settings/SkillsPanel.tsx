import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactElement } from 'react'
import { FileUp, Maximize2, Minimize2, Pencil, Trash2 } from 'lucide-react'
import type { SkillDTO } from '@shared/schemas/settings.schema'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { ScrollArea } from '../ui/scroll-area'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import ConfirmDialog from '../common/ConfirmDialog'
import EmptyState from '../common/EmptyState'
import { SettingsFeedback, SettingsRow, SettingsSection } from './SettingsLayout'

const MAX_ZIP_BYTES = 20 * 1024 * 1024

interface Feedback {
  ok: boolean
  text: string
}

// 技能描述：过长时折叠为两行，可展开/收起；展开后在固定高度内滚动查看全文
function SkillDescription({
  text,
  meta,
  expanded,
  onToggle,
}: {
  text: string
  meta: string
  expanded: boolean
  onToggle: () => void
}): ReactElement {
  const collapsible = text.length > 60
  return (
    <div className="space-y-0.5">
      <p
        className={cn(
          'break-words text-[12px] leading-5 text-muted-foreground',
          expanded ? 'max-h-[120px] overflow-y-auto pr-1' : 'line-clamp-2'
        )}
      >
        {text}
      </p>
      <div className="flex items-center gap-1.5 text-[12px] leading-5 text-muted-foreground">
        <span>{meta}</span>
        {collapsible && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            className="text-foreground/70 underline-offset-2 hover:text-foreground hover:underline"
          >
            {expanded ? '收起' : '展开'}
          </button>
        )}
      </div>
    </div>
  )
}

// 设置页「技能配置」：导入 skill zip、逐项开关、查看/编辑文件、删除
export default function SkillsPanel(): ReactElement {
  const [skills, setSkills] = useState<SkillDTO[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Feedback | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [files, setFiles] = useState<Record<string, string>>({})
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<SkillDTO | null>(null)
  // 已展开描述的技能 id 集合
  const [descExpanded, setDescExpanded] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const reload = useCallback(async (): Promise<void> => {
    try {
      setSkills(await window.tutorApi.listSkills())
    } catch {
      setSkills([])
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const closeFiles = (): void => {
    setExpanded(false)
    setExpandedId(null)
    setFiles({})
    setSelectedPath(null)
    setDraft('')
  }

  const openFiles = async (skill: SkillDTO): Promise<void> => {
    setMsg(null)
    if (expandedId === skill.id) {
      closeFiles()
      return
    }
    setBusy(true)
    try {
      const next = await window.tutorApi.getSkillFiles({ id: skill.id })
      setExpandedId(skill.id)
      setExpanded(false)
      setFiles(next)
      const paths = Object.keys(next)
      const first = paths.includes('SKILL.md') ? 'SKILL.md' : paths[0] ?? null
      setSelectedPath(first)
      setDraft(first ? next[first] : '')
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : '读取技能文件失败' })
    } finally {
      setBusy(false)
    }
  }

  const selectFile = (path: string): void => {
    setSelectedPath(path)
    setDraft(files[path] ?? '')
  }

  const saveFile = async (): Promise<void> => {
    if (!expandedId || !selectedPath) return
    setBusy(true)
    setMsg(null)
    try {
      await window.tutorApi.saveSkillFile({ id: expandedId, path: selectedPath, content: draft })
      setFiles((prev) => ({ ...prev, [selectedPath]: draft }))
      setMsg({ ok: true, text: '已保存，下一次对话生效' })
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : '保存失败' })
    } finally {
      setBusy(false)
    }
  }

  const handleImport = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > MAX_ZIP_BYTES) {
      setMsg({ ok: false, text: '压缩包不能超过 20MB' })
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result ?? '').replace(/^data:[^,]*,/, ''))
        reader.onerror = () => reject(new Error('读取压缩包失败'))
        reader.readAsDataURL(file)
      })
      const created = await window.tutorApi.importSkillZip({ base64, fileName: file.name })
      await reload()
      setMsg({ ok: true, text: `已导入 ${created.length} 个技能` })
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : '导入失败' })
    } finally {
      setBusy(false)
    }
  }

  const handleToggle = async (item: SkillDTO): Promise<void> => {
    setBusy(true)
    setMsg(null)
    try {
      await window.tutorApi.setSkillEnabled({ id: item.id, enabled: !item.enabled })
      setSkills((prev) =>
        prev.map((skill) => (skill.id === item.id ? { ...skill, enabled: !skill.enabled } : skill))
      )
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : '保存失败，请重试' })
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (): Promise<void> => {
    if (!deleteTarget) return
    setBusy(true)
    setMsg(null)
    try {
      await window.tutorApi.deleteSkill(deleteTarget.id)
      if (expandedId === deleteTarget.id) closeFiles()
      await reload()
      setMsg({ ok: true, text: `已删除技能 ${deleteTarget.name}` })
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : '删除失败' })
    } finally {
      setBusy(false)
      setDeleteTarget(null)
    }
  }

  const toggleDesc = (id: string): void => {
    setDescExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const filePaths = Object.keys(files).sort()

  return (
    <>
      <SettingsSection
        title="技能"
        action={
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(event) => void handleImport(event)}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp /> 导入 Skill 压缩包
            </Button>
          </>
        }
      >
        {msg && (
          <SettingsRow title="提示" description={<SettingsFeedback msg={msg} />} />
        )}
        {skills.length === 0 ? (
          <EmptyState
            compact
            icon={<FileUp />}
            title="还没有导入技能"
            description="选择包含 SKILL.md 的 zip 压缩包即可导入"
          />
        ) : (
          skills.map((item) => (
            <SettingsRow
              key={item.id}
              title={item.name}
              description={
                <SkillDescription
                  text={item.description || '无描述'}
                  meta={`· ${item.fileCount} 个文件${item.builtin ? ' · 内置' : ''}`}
                  expanded={descExpanded.has(item.id)}
                  onToggle={() => toggleDesc(item.id)}
                />
              }
              control={
                <div className="flex shrink-0 items-center gap-1">
                  {/* 内置技能不可编辑：禁用按钮并用外层 title 提示（禁用按钮自身不触发悬浮提示） */}
                  <span
                    title={item.builtin ? '内置技能不可编辑' : undefined}
                    className={cn('inline-flex', item.builtin && 'cursor-not-allowed')}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={busy || item.builtin}
                      className={cn(item.builtin && 'pointer-events-none')}
                      aria-label={expandedId === item.id ? '收起技能文件' : '查看或编辑技能文件'}
                      title={item.builtin ? undefined : expandedId === item.id ? '收起文件' : '查看/编辑文件'}
                      onClick={() => void openFiles(item)}
                    >
                      <Pencil />
                    </Button>
                  </span>
                  {item.builtin ? (
                    <span title="内置技能不可删除" className="inline-flex cursor-not-allowed">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled
                        className="pointer-events-none"
                        aria-label="内置技能不可删除"
                      >
                        <Trash2 />
                      </Button>
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={busy}
                      aria-label="删除技能"
                      title="删除"
                      onClick={() => setDeleteTarget(item)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                  <Switch
                    checked={item.enabled}
                    disabled={busy}
                    onCheckedChange={() => void handleToggle(item)}
                    aria-label={`启用 ${item.name}`}
                  />
                </div>
              }
            >
              {expandedId === item.id && (
                <div className="mt-3">
                  {filePaths.length === 0 ? (
                    <p className="rounded-lg border border-border bg-card p-3 text-[12px] text-muted-foreground">
                      该技能没有可编辑的文件
                    </p>
                  ) : (
                    // 单一矩形外框统一承载左右两块，固定高度保证文件列表与文本域严格等高
                    // 桌面端宽度足够，统一按横向 row 布局，避免堆叠时高度分配不可靠
                    <div
                      className={cn(
                        'flex overflow-hidden rounded-lg border border-border bg-card transition-[height] duration-200',
                        expanded ? 'h-[60vh]' : 'h-[280px]'
                      )}
                    >
                      {/* 放大态隐藏左侧文件列表，把整行宽度让给右侧编辑看板 */}
                      {!expanded && (
                        // 外框已有描边，列表只保留右侧分隔线，滚动交由 ScrollArea 视口处理
                        <ScrollArea
                          className="h-full w-[180px] shrink-0 border-r border-border"
                          viewportClassName="p-1"
                        >
                          {filePaths.map((path) => (
                            <button
                              key={path}
                              type="button"
                              onClick={() => selectFile(path)}
                              className={`flex w-full truncate rounded-md px-2 py-1.5 text-left text-[12px] transition-colors ${
                                selectedPath === path
                                  ? 'bg-accent font-medium text-foreground'
                                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                              }`}
                            >
                              {path}
                            </button>
                          ))}
                        </ScrollArea>
                      )}
                      {/* 编辑看板占满剩余宽度，按钮组相对它绝对定位 */}
                      <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
                        {/* 放大/收起与保存按钮统一固定在编辑看板右上角 */}
                        <div className="absolute right-1 top-1 z-10 flex items-center gap-1 rounded-[8px] bg-card/90 px-1 backdrop-blur-sm">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-expanded={expanded}
                            aria-label={expanded ? '收起技能文件编辑区' : '放大技能文件编辑区'}
                            title={expanded ? '收起' : '放大'}
                            onClick={() => setExpanded((prev) => !prev)}
                          >
                            {expanded ? <Minimize2 /> : <Maximize2 />}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy || !selectedPath}
                            onClick={() => void saveFile()}
                          >
                            保存文件
                          </Button>
                        </div>
                        <Textarea
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          aria-label="技能文件内容"
                          className={cn(
                            // 文本域撑满编辑列，去掉自身边框与圆角，融入外框
                            'h-full min-h-0 flex-1 resize-none rounded-none border-0 bg-transparent',
                            // 顶部留出按钮组高度，避免文字被右上角按钮压住
                            'pt-10 font-mono text-[12px] leading-relaxed focus-visible:ring-0'
                          )}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </SettingsRow>
          ))
        )}
      </SettingsSection>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null)
        }}
        title="删除这个技能？"
        description={deleteTarget ? `「${deleteTarget.name}」将被移除，下一次对话生效。` : undefined}
        confirmText="删除"
        destructive
        onConfirm={() => void handleDelete()}
      />
    </>
  )
}
