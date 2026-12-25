import type { ReactElement } from 'react'
import ArtifactsPage from './ArtifactsPage'

interface Props {
  // 进入目标对话后切到学习页
  onOpenConversation?: () => void
}

// 资料库页：只保留产物页签
export default function LibraryPage({ onOpenConversation }: Props): ReactElement {
  return (
    <main className="flex min-h-0 flex-1 bg-white">
      <ArtifactsPage onOpenConversation={onOpenConversation} />
    </main>
  )
}
