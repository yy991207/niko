import { JsonValueScanner } from '@shared/utils/jsonScan'

// 流式 JSON 数组拆块器：从模型增量输出中按花括号配对切出完整的卡片 JSON 字符串
export class JsonBlockScanner {
  private readonly scanner = new JsonValueScanner({ container: true })

  push(chunk: string): string[] {
    return this.scanner.push(chunk)
  }
}
