import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import './stores/useThemeStore'
import { installAutoHideScrollbar } from './lib/scrollbar'
import { isMacPlatform } from './lib/utils'

// macOS 窗口使用系统 vibrancy：打上标记，让 index.css 取消 body 的不透明底色
if (isMacPlatform) document.documentElement.dataset.platform = 'mac'

// 全局只装一次：滚动时显示滚动条滑块，停止滚动自动隐藏
installAutoHideScrollbar()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
