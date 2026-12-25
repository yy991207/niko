import { useState, type ReactElement } from 'react'
import ArtifactsPage from './ArtifactsPage'
import MistakeBookPage from './MistakeBookPage'

interface Props {
  // 进入目标对话后切到学习页
  onOpenConversation?: () => void
}

type LibraryTab = 'artifacts' | 'mistakes'

// 资料库页：合并原「产物」与「错题本」，通过左栏标题旁的切换按钮在两个页签间切换
export default function LibraryPage({ onOpenConversation }: Props): ReactElement {
  const [tab, setTab] = useState<LibraryTab>('artifacts')

  return (
    <main className="flex min-h-0 flex-1 bg-white">
      {tab === 'artifacts' ? (
        <ArtifactsPage
          onOpenConversation={onOpenConversation}
          onSwitchTab={() => setTab('mistakes')}
        />
      ) : (
        <MistakeBookPage onSwitchTab={() => setTab('artifacts')} />
      )}
    </main>
  )
}
