// 文本显示与语音朗读的轻量转换工具，不依赖 LaTeX 渲染

const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
  pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Omega: 'Ω',
}

const SYMBOLS: Record<string, string> = {
  times: '×', div: '÷', cdot: '·', pm: '±', mp: '∓',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡',
  infty: '∞', angle: '∠', triangle: '△', perp: '⊥', parallel: '∥',
  because: '∵', therefore: '∴', degree: '°', circ: '°', cdots: '…', ldots: '…', dots: '…',
  sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', lg: 'lg',
  cup: '∪', cap: '∩', subset: '⊂', in: '∈', notin: '∉', forall: '∀', exists: '∃',
  to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒',
}

const SUPERSCRIPT: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷',
  '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', n: 'ⁿ', x: 'ˣ', y: 'ʸ',
}

const SUBSCRIPT: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇',
  '8': '₈', '9': '₉', '+': '₊', '-': '₋', a: 'ₐ', n: 'ₙ', x: 'ₓ',
}

const SPOKEN: Record<string, string> = {
  times: ' 乘 ', div: ' 除以 ', cdot: ' 乘 ', pm: ' 正负 ', mp: ' 负正 ',
  le: ' 小于等于 ', leq: ' 小于等于 ', ge: ' 大于等于 ', geq: ' 大于等于 ',
  ne: ' 不等于 ', neq: ' 不等于 ', approx: ' 约等于 ',
  pi: ' 派 ', alpha: ' 阿尔法 ', beta: ' 贝塔 ', gamma: ' 伽马 ', delta: ' 德尔塔 ',
  theta: ' 西塔 ', lambda: ' 兰姆达 ', mu: ' 缪 ', sigma: ' 西格玛 ', phi: ' 斐 ', omega: ' 欧米伽 ',
  Delta: ' 德尔塔 ', pi2: ' 派 ',
  angle: ' 角 ', triangle: ' 三角形 ', infty: ' 无穷大 ', because: ' 因为 ', therefore: ' 所以 ',
  degree: ' 度 ', circ: ' 度 ', sin: ' 正弦 ', cos: ' 余弦 ', tan: ' 正切 ',
  log: ' 对数 ', ln: ' 自然对数 ',
}

function mapChars(
  value: string,
  map: Record<string, string>,
  fallbackPrefix: string,
  fallbackSuffix = ''
): string {
  const chars = [...value]
  if (chars.length > 0 && chars.every((c) => c in map)) {
    return chars.map((c) => map[c]).join('')
  }
  return `${fallbackPrefix}${value}${fallbackSuffix}`
}

// 反复替换支持简单嵌套的分数（\frac / \dfrac / \tfrac）
function replaceFractions(text: string, format: (num: string, den: string) => string): string {
  let s = text
  for (let i = 0; i < 4; i++) {
    const next = s.replace(
      /\\[dt]?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,
      (_m, a: string, b: string) => format(a.trim(), b.trim())
    )
    if (next === s) break
    s = next
  }
  return s
}

// 根号：\sqrt[n]{x} 与 \sqrt{x}
function replaceSqrt(
  text: string,
  indexed: (n: string, x: string) => string,
  plain: (x: string) => string
): string {
  return text
    .replace(/\\sqrt\s*\[([^\]]+)\]\s*\{([^{}]+)\}/g, (_m, n: string, x: string) => indexed(n, x))
    .replace(/\\sqrt\s*\{([^{}]+)\}/g, (_m, x: string) => plain(x))
}

// 右侧卡片与聊天区显示用：把 $...$ 和常见 LaTeX 命令转成可读纯文本，不做 LaTeX 渲染
export function stripLatexForDisplay(text: string): string {
  if (!text) return text
  let s = text.replace(/\$\$?/g, '')
  s = replaceFractions(s, (num, den) => {
    const simple = /^[\w.\d]+$/i.test(num) && /^[\w.\d]+$/i.test(den)
    return simple ? `${num}/${den}` : `(${num})/(${den})`
  })
  s = replaceSqrt(
    s,
    (n, x) => `${n}次根号(${x})`,
    (x) => `√(${x})`
  )
  // 上标下标
  s = s.replace(/\^\s*\{([^{}]+)\}/g, (_m, p: string) => mapChars(p.trim(), SUPERSCRIPT, '^(', ')'))
  s = s.replace(/\^\s*([0-9A-Za-z+-])/g, (_m, p: string) => mapChars(p, SUPERSCRIPT, '^'))
  s = s.replace(/_\s*\{([^{}]+)\}/g, (_m, p: string) => mapChars(p.trim(), SUBSCRIPT, '_(', ')'))
  s = s.replace(/_\s*([0-9A-Za-z])/g, (_m, p: string) => mapChars(p, SUBSCRIPT, '_'))
  // 去装饰命令
  s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|mbox)\s*\{([^{}]*)\}/g, '$1')
  s = s.replace(/\\left|\\right/g, '')
  s = s.replace(/\\[,;:! ]/g, ' ')
  s = s.replace(/\\(?:quad|qquad)/g, ' ')
  s = s.replace(/\\\\/g, ' ')
  // 常见符号与希腊字母
  s = s.replace(/\\([A-Za-z]+)/g, (_m, name: string) => GREEK[name] ?? SYMBOLS[name] ?? name)
  s = s.replace(/[{}]/g, '')
  return s.replace(/[ \t]{2,}/g, ' ').trim()
}

// 答疑语音朗读用：去掉 markdown 标记，并把常见 LaTeX 写法转成口语
export function textToSpeech(text: string): string {
  let result = text
  // 去掉 markdown 标题标记与强调标记
  result = result.replace(/^\s*#{1,6}\s*/gm, '')
  result = result.replace(/\*\*(.+?)\*\*/g, '$1')
  result = result.replace(/\*(.+?)\*/g, '$1')
  result = result.replace(/`(.+?)`/g, '$1')
  result = result.replace(/^\s*[-*+]\s+/gm, '')
  result = result.replace(/^\s*\d+\.\s+/gm, '')

  // 公式转口语：逐个处理 $...$ 片段
  result = result.replace(/\$\$?([^$]+?)\$\$?/g, (_all, expr: string) => latexToSpeech(expr))

  // 清理多余空白
  return result.replace(/[ \t]{2,}/g, ' ').trim()
}

// 常见数学表达式转口语
function latexToSpeech(expr: string): string {
  let s = replaceFractions(expr, (num, den) => `${den} 分之 ${num} `)
  s = replaceSqrt(
    s,
    (n, x) => ` ${n} 次根号 ${x} `,
    (x) => ` 根号 ${x} `
  )
  // 幂
  s = s.replace(/\^\s*\{?\s*([0-9A-Za-z+-]+)\s*\}?/g, (_m, p: string) => {
    if (p === '2') return ' 的平方'
    if (p === '3') return ' 的立方'
    return ` 的 ${p} 次方`
  })
  // 命令替换为中文读法
  s = s.replace(/\\([A-Za-z]+)/g, (_m, name: string) => SPOKEN[name] ?? GREEK[name] ?? ' ')
  s = s.replace(/[{}]/g, ' ')
  // 常见符号口语化
  s = s.replace(/\+/g, ' 正 ')
  s = s.replace(/-/g, ' 负 ')
  s = s.replace(/=/g, ' 等于 ')
  s = s.replace(/[×·]/g, ' 乘 ')
  s = s.replace(/÷/g, ' 除以 ')
  s = s.replace(/\./g, ' 点 ')
  s = s.replace(/[()（）]/g, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  return s || '某公式'
}
