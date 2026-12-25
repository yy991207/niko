import type { ReactElement, ReactNode } from 'react'
import type { ArtifactDetailDTO } from '@shared/schemas/ipc'
import { cn } from '@renderer/lib/utils'
import {
  Artifact,
  ArtifactActions,
  ArtifactClose,
  ArtifactContent,
  ArtifactDescription,
  ArtifactHeader,
  ArtifactTitle,
} from '../ai-elements/artifact'
import LessonPreview from '../textbook/LessonPreview'
import MarkdownDocument from './MarkdownDocument'

interface Props {
  detail: ArtifactDetailDTO | null
  // 加载中或空预览时的占位文案
  emptyText?: string
  // 标题栏右侧的额外操作按钮
  actions?: ReactNode
  onClose?: () => void
  // 学习页已有自己的面板标题栏，可隐藏 Artifact 自带标题栏
  showHeader?: boolean
  className?: string
}

// 产物格式显示名：资料库列表与预览标题栏统一使用
export function formatLabel(format: string): string {
  if (format === 'lesson') return '讲义'
  if (format === 'md') return 'Markdown'
  if (format === 'html') return 'HTML'
  return format ? format.toUpperCase() : '未知格式'
}

// 按产物格式渲染正文：讲义用卡片视图，html 用 iframe 沙箱渲染，其它格式暂不支持（md 走 MarkdownDocument）
function ArtifactBody({ detail }: { detail: ArtifactDetailDTO }): ReactElement {
  if (detail.kind === 'lesson') {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <LessonPreview
          blocks={detail.blocks}
          narration={detail.narration}
          interactive={false}
          emptyText="该产物暂无内容"
        />
      </div>
    )
  }
  if (detail.format === 'html') {
    return (
      <iframe
        title={detail.title || '产物预览'}
        sandbox=""
        srcDoc={detail.content}
        className="h-full min-h-[360px] w-full flex-1 border-0 bg-white"
      />
    )
  }
  return (
    <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
      暂不支持预览 {formatLabel(detail.format)} 格式
    </div>
  )
}

// 产物预览：AI Elements Artifact 外壳（标题栏 + 操作区 + 内容区），内容按格式渲染
export default function ArtifactViewer({
  detail,
  emptyText = '正在加载产物…',
  actions,
  onClose,
  showHeader = true,
  className,
}: Props): ReactElement {
  // md 文档按阅读页渲染：白底文档、面包屑 + 大标题 + 正文，不套卡片外壳
  if (detail?.format === 'md' && detail.kind !== 'lesson') {
    return (
      <MarkdownDocument
        detail={detail}
        breadcrumbRoot={showHeader ? '资料库' : undefined}
        className={className}
      />
    )
  }
  return (
    <Artifact className={cn('min-h-0 min-w-0 flex-1', className)}>
      {showHeader && (
        <ArtifactHeader className="shrink-0">
          <div className="min-w-0">
            <ArtifactTitle className="truncate">{detail?.title || '未命名产物'}</ArtifactTitle>
            {detail && (
              <ArtifactDescription className="truncate text-xs">
                {formatLabel(detail.format)}
                {detail.path ? ` · ${detail.path}` : ''}
              </ArtifactDescription>
            )}
          </div>
          <ArtifactActions className="shrink-0">
            {actions}
            {onClose && <ArtifactClose onClick={onClose} />}
          </ArtifactActions>
        </ArtifactHeader>
      )}
      <ArtifactContent className={cn('flex min-h-0 flex-1 flex-col', detail ? 'p-0' : 'p-6')}>
        {detail ? (
          <ArtifactBody detail={detail} />
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            {emptyText}
          </div>
        )}
      </ArtifactContent>
    </Artifact>
  )
}
