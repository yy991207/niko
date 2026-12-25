// CDP 冒烟测试：验证思考过程滚动条、TraceItem 渲染与后台子 agent 复用主 agent 模型配置
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const CDP_HOST = 'http://127.0.0.1:9222'
const AGENT_DIR = join(process.env.APPDATA || homedir(), 'ai-tutor', 'pi-agent')

function assert(condition, message) {
  if (!condition) throw new Error(message)
  console.log(`PASS ${message}`)
}

// 连接 Electron 渲染页并执行 CDP Runtime.evaluate
async function connectPage() {
  const pages = await (await fetch(`${CDP_HOST}/json/list`)).json()
  const page = pages.find((p) => p.type === 'page' && p.url.startsWith('http://localhost:5173'))
  if (!page) throw new Error('未找到 Electron 页面')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let seq = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  })
  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }))
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails))
    return res.result?.result?.value
  }
  return { evaluate, close: () => ws.close() }
}

// 查找最新一次后台子 agent 的会话文件
function findLatestSubagentSession(dir) {
  const found = []
  const walk = (current) => {
    for (const entry of readdirSync(current)) {
      const full = join(current, entry)
      const stat = statSync(full)
      if (stat.isDirectory()) walk(full)
      else if (entry === 'session.jsonl' && full.includes('run-')) found.push({ full, mtime: stat.mtimeMs })
    }
  }
  if (existsSync(dir)) walk(dir)
  found.sort((a, b) => b.mtime - a.mtime)
  return found[0]?.full
}

const page = await connectPage()
try {
  const result = await page.evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button')].filter((b) => b.textContent.includes('思考过程'))
    if (!buttons.length) return { error: '当前会话没有思考过程' }
    for (const button of buttons) {
      if (button.getAttribute('data-state') !== 'open') button.click()
    }
    return { opened: buttons.length }
  })()`)
  assert(!result.error, result.error || `已展开思考过程 ${result.opened} 条`)
  await new Promise((resolve) => setTimeout(resolve, 400))

  const scrollCheck = await page.evaluate(`(() => {
    const roots = [...document.querySelectorAll('.max-h-48.relative.overflow-hidden')]
    if (!roots.length) return { error: '未找到思考内容滚动容器' }
    let root = null
    let viewport = null
    for (const candidate of roots) {
      const currentViewport = candidate.querySelector('[class*="whitespace-pre-wrap"]')
      if (!currentViewport) continue
      if (!viewport || currentViewport.scrollHeight > viewport.scrollHeight) {
        root = candidate
        viewport = currentViewport
      }
    }
    if (!root || !viewport) return { error: '未找到可滚动的思考内容容器' }
    const bar = root.querySelector('[data-orientation="vertical"]')
    const thumb = bar?.querySelector('[class*="bg-black"]')
    if (!bar) return { error: '滚动容器结构不完整' }
    viewport.scrollTop = 100
    const scrolled = viewport.scrollTop
    return {
      scrollHeight: viewport.scrollHeight,
      clientHeight: viewport.clientHeight,
      scrollTop: scrolled,
      barState: bar.getAttribute('data-state'),
      thumbHeight: thumb?.clientHeight ?? 0,
      thumbBg: thumb ? getComputedStyle(thumb).backgroundColor : '',
    }
  })()`)
  assert(!scrollCheck.error, scrollCheck.error || '思考内容滚动容器存在')
  assert(scrollCheck.scrollHeight > scrollCheck.clientHeight, '思考内容超出容器高度')
  assert(scrollCheck.scrollTop > 0, '思考内容可通过滚动条容器滚动')
  assert(scrollCheck.barState === 'visible', '滚动条始终显示')
  assert(scrollCheck.thumbHeight > 0, '滚动条滑块已渲染')
  assert(scrollCheck.thumbBg !== 'rgba(0, 0, 0, 0)', `滑块颜色可见: ${scrollCheck.thumbBg}`)

  await page.evaluate(`(() => {
    const roots = [...document.querySelectorAll('[data-slot="trace"]')]
    for (const root of roots) {
      for (const button of root.querySelectorAll('button')) {
        if (button.getAttribute('data-state') === 'closed') button.click()
      }
    }
  })()`)
  await new Promise((resolve) => setTimeout(resolve, 400))

  const traceCheck = await page.evaluate(`(() => {
    const text = [...document.querySelectorAll('[data-slot="trace"]')].map((el) => el.innerText).join('\\n')
    return {
      tool: text.includes('调用工具'),
      subagent: text.includes('delegate'),
      source: text.includes('使用了') && text.includes('来源'),
      error: text.includes('失败'),
      detail: [...document.querySelectorAll('[data-slot="trace"] pre')].length,
    }
  })()`)
  assert(traceCheck.tool, 'TraceItem 渲染工具调用')
  assert(traceCheck.subagent, 'TraceItem 渲染子 agent')
  assert(traceCheck.source, 'TraceItem 渲染来源')
  assert(traceCheck.error, 'TraceItem 渲染错误')
  assert(traceCheck.detail > 0, 'TraceItem 详情可展开查看')

  const extensionPath = join(AGENT_DIR, 'extensions', 'ai-tutor-provider.js')
  assert(existsSync(extensionPath), '后台子 agent 的 provider 扩展文件已生成')
  const latestSession = findLatestSubagentSession(join(AGENT_DIR, 'sessions'))
  assert(Boolean(latestSession), '存在后台子 agent 会话文件')
  const sessionText = readFileSync(latestSession, 'utf-8')
  assert(sessionText.includes('"provider":"ai-tutor"'), '后台子 agent 使用主 agent 的 ai-tutor provider')
  assert(!sessionText.includes('not found'), '后台子 agent 会话无模型 not found 错误')
} finally {
  page.close()
}
