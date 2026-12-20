// 流式 JSON 数组拆块器：从模型增量输出中按花括号配对切出完整的卡片 JSON 字符串
export class JsonBlockScanner {
  private started = false
  private depth = 0
  private inString = false
  private escape = false
  private current = ''

  push(chunk: string): string[] {
    const completed: string[] = []
    for (const ch of chunk) {
      if (!this.started) {
        if (ch === '[') {
          this.started = true
        }
        continue
      }
      if (this.depth === 0) {
        if (ch === '{') {
          this.depth = 1
          this.current = '{'
          this.inString = false
          this.escape = false
        }
        continue
      }
      this.current += ch
      if (this.inString) {
        if (this.escape) {
          this.escape = false
        } else if (ch === '\\') {
          this.escape = true
        } else if (ch === '"') {
          this.inString = false
        }
      } else if (ch === '"') {
        this.inString = true
      } else if (ch === '{') {
        this.depth++
      } else if (ch === '}') {
        this.depth--
        if (this.depth === 0) {
          completed.push(this.current)
          this.current = ''
        }
      }
    }
    return completed
  }
}
