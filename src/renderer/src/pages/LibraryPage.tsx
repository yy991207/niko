import type { ReactElement } from 'react'
import ArtifactsPage from './ArtifactsPage'

interface Props {
  // 进入目标对话后切到学习页
  onOpenConversation?: () => void
  // 左侧栏是否展开：收起时内容顶到窗口左侧，需要给 macOS 红黄绿控制按钮留出顶部空间
  sidebarOpen: boolean
  // 展开左侧栏（仅侧栏收起时显示按钮）
  onToggleSidebar: () => void
}

// 资料库页：只保留产物页签
export default function LibraryPage({
  onOpenConversation,
  sidebarOpen,
  onToggleSidebar,
}: Props): ReactElement {
  return (
    <main className="app-content-root flex min-h-0 flex-1 bg-background">
      <ArtifactsPage
        onOpenConversation={onOpenConversation}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={onToggleSidebar}
      />
    </main>
  )
}
