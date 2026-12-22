// JSON 文本扫描器：跟踪括号配对与字符串/转义，产出完整的 JSON 值文本
// - 默认模式：从整段文本中取第一个完整的对象或数组（用于从模型整段输出中提取 JSON）
// - container 模式：跳过最外层数组，逐个产出数组内的完整对象（用于流式卡片切块）
export class JsonValueScanner {
  private readonly containerMode: boolean
  private started = false
  private inContainer = false
  private openChar = ''
  private closeChar = '}'
  private depth = 0
  private inString = false
  private escape = false
  private current = ''

  constructor(options: { container?: boolean } = {}) {
    this.containerMode = Boolean(options.container)
  }

  push(chunk: string): string[] {
    const completed: string[] = []
    for (const ch of chunk) {
      if (!this.started) {
        if (ch !== '{' && ch !== '[') continue
        if (this.containerMode) {
          // 容器模式只接受最外层数组，数组本身不收集
          if (ch !== '[') continue
          this.started = true
          this.inContainer = true
        } else {
          this.started = true
          this.openChar = ch
          this.closeChar = ch === '{' ? '}' : ']'
          this.current = ch
          this.depth = 1
        }
        continue
      }

      if (this.inContainer) {
        if (this.depth === 0) {
          // 数组内的每个顶层对象单独收集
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
          if (this.escape) this.escape = false
          else if (ch === '\\') this.escape = true
          else if (ch === '"') this.inString = false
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
        continue
      }

      this.current += ch
      if (this.inString) {
        if (this.escape) this.escape = false
        else if (ch === '\\') this.escape = true
        else if (ch === '"') this.inString = false
      } else if (ch === '"') {
        this.inString = true
      } else if (ch === this.openChar) {
        this.depth++
      } else if (ch === this.closeChar) {
        this.depth--
        if (this.depth === 0) {
          completed.push(this.current)
          this.current = ''
          this.started = false
        }
      }
    }
    return completed
  }
}
