// info 子进程流缓冲：按行切分标准输出与保留有界标准错误尾部

/** 按行切分的标准输出缓冲 */
export class JsonlLineBuffer {
  /** 未完成的当前行 */
  private buffer = ''
  /** 行回调 */
  private readonly onLine: (line: string) => void

  constructor(onLine: (line: string) => void) {
    this.onLine = onLine
  }

  /** 追加分片并派发完整行 */
  push(chunk: string): void {
    this.buffer += chunk
    let index = this.buffer.indexOf('\n')
    while (index >= 0) {
      const line = this.buffer.slice(0, index).replace(/\r$/, '')
      this.buffer = this.buffer.slice(index + 1)
      this.onLine(line)
      index = this.buffer.indexOf('\n')
    }
  }
}

/** 仅保留末尾若干字符的标准错误缓冲 */
export class StderrTail {
  /** 当前尾部内容 */
  private content = ''
  /** 保留字符上限 */
  private readonly limit: number

  constructor(limit: number) {
    this.limit = Math.max(0, limit)
  }

  /** 当前尾部内容 */
  get value(): string {
    return this.content
  }

  /** 追加分片并截断到上限 */
  push(chunk: string): void {
    if (this.limit === 0) {
      this.content = ''
      return
    }
    this.content = (this.content + chunk).slice(-this.limit)
  }
}
