import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import './stores/useThemeStore'
import { installAutoHideScrollbar } from './lib/scrollbar'

// 全局只装一次：滚动时显示滚动条滑块，停止滚动自动隐藏
installAutoHideScrollbar()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
