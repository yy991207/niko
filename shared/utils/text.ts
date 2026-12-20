// 文本显示与语音朗读的轻量转换工具，不依赖 LaTeX 渲染

// 右侧卡片显示用：去掉 $...$ 的美元符号，保留数学表达式原文
export function stripLatexForDisplay(text: string): string {
  return text.replace(/\$\$?/g, '')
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
  result = result.replace(/\$\$?([^$]+?)\$\$?/g, (_all, expr: string) => latexToSpeech(expr.trim()))

  // 清理多余空白
  return result.replace(/[ \t]{2,}/g, ' ').trim()
}

// 常见数学表达式转口语，复杂表达式念作“某公式”
function latexToSpeech(expr: string): string {
  // 分数：\frac{a}{b} -> a 分之 b
  if (/\\frac\{[^}]+\}\{[^}]+\}/.test(expr)) {
    const matched = expr.match(/\\frac\{([^}]+)\}\{([^}]+)\}/)
    if (matched) return `${matched[2]} 分之 ${matched[1]}`
  }
  // 根号：\sqrt{x} -> 根号 x
  const sqrt = expr.match(/\\sqrt\{([^}]+)\}/)
  if (sqrt) return `根号 ${sqrt[1]}`
  // 只含数字、正负号、小数点、常见运算符的简单表达式，可直接读
  if (/^[0-9+\-=.×÷()\s]+$/.test(expr)) {
    return expr
      .replace(/\+/g, ' 正 ')
      .replace(/-/g, ' 负 ')
      .replace(/=/g, ' 等于 ')
      .replace(/×/g, ' 乘 ')
      .replace(/÷/g, ' 除以 ')
      .replace(/\./g, ' 点 ')
      .replace(/\s+/g, ' ')
      .trim()
  }
  // 单个字母变量直接读
  if (/^[a-zA-Z]$/.test(expr)) return expr
  // 其他复杂表达式跳过
  return '某公式'
}
