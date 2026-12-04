// info 终端能力查询应答：识别 DA1、DSR 光标位置与 OSC 颜色查询并生成回写串

/** 可回答的终端查询模式：CSI 设备属性/状态查询与 OSC 10/11 颜色查询 */
const TERMINAL_QUERY_PATTERN = new RegExp(
  String.raw`\x1b\[([?>=]?)([0-9;]*)([nc])|\x1b\](10|11);\?(\x07|\x1b\\)`,
  'gu',
)

/** 光标位置查询的固定应答：无真实屏幕时统一回主位置 */
const CURSOR_POSITION_RESPONSE = '\x1b[1;1R'

/** 跨块保留的未完成转义序列最大长度，避免长尾普通输出被误留 */
const MAX_PARTIAL_QUERY_LENGTH = 32

/** 单次扫描结果：可回写应答与被保留的未完成转义尾串 */
interface TerminalQueryScanResult {
  /** 应写回 PTY 的应答串 */
  replies: string
  /** 留待下一块拼接的未完成转义序列 */
  residual: string
}

/** 计算单条查询对应的终端应答，无法回答时返回空串 */
function replyForTerminalQuery(match: RegExpMatchArray): string {
  // CSI 查询的最终字节
  const final = match[3]
  if (final !== undefined) {
    // CSI 中间字节
    const intermediate = match[1]
    // CSI 参数字符串
    const params = match[2] ?? ''
    if (final === 'c') {
      // 仅空参数或显式 0 视为查询，避免把自身应答再次识别为查询
      const isQuery = params === '' || params === '0'
      // 次级设备属性查询
      if (intermediate === '>') {
        return isQuery ? '\x1b[>0;10;1c' : ''
      }
      // 主设备属性查询（含显式 0 参数）
      if (intermediate === '') {
        return isQuery ? '\x1b[?1;2c' : ''
      }
      // 私有或三级设备属性查询保持静默
      return ''
    }
    // 私有 DSR 形式（如 DECXCPR）保持静默
    if (intermediate !== '') {
      return ''
    }
    // 查询选择符
    const selector = params.split(';', 1)[0]
    if (selector === '6') {
      return CURSOR_POSITION_RESPONSE
    }
    if (selector === '5') {
      return '\x1b[0n'
    }
    return ''
  }
  // OSC 颜色查询选择符
  const selector = match[4]
  // 按请求使用的终止符回复
  const terminator = match[5] ?? '\x07'
  if (selector === '10') {
    return `\x1b]10;rgb:ffff/ffff/ffff${terminator}`
  }
  if (selector === '11') {
    return `\x1b]11;rgb:0000/0000/0000${terminator}`
  }
  return ''
}

/** 扫描缓冲串，返回应答与未完成尾部转义 */
function scanTerminalQueries(buffer: string): TerminalQueryScanResult {
  // 累计应答串
  let replies = ''
  // 最后一条匹配结束位置
  let lastMatchEnd = 0
  for (const match of buffer.matchAll(TERMINAL_QUERY_PATTERN)) {
    lastMatchEnd = (match.index ?? 0) + match[0].length
    replies += replyForTerminalQuery(match)
  }
  // 尾部转义起始位置
  const escapeIndex = buffer.lastIndexOf('\x1b')
  // 仅保留匹配之后的短尾转义，供下一块拼接
  const residual =
    escapeIndex >= lastMatchEnd && buffer.length - escapeIndex <= MAX_PARTIAL_QUERY_LENGTH
      ? buffer.slice(escapeIndex)
      : ''
  return { replies, residual }
}

/** 识别并回答单个输出块中的终端查询，未匹配时返回空串 */
export function respondToTerminalQueries(chunk: string): string {
  return scanTerminalQueries(chunk).replies
}

/** 有状态查询应答器：跨输出块保留未完成转义序列 */
export class TerminalQueryResponder {
  /** 未完成转义尾串 */
  private residual = ''

  /** 输入一个输出块并返回应写回 PTY 的应答串 */
  feed(chunk: string): string {
    // 当前扫描结果
    const scan = scanTerminalQueries(this.residual + chunk)
    this.residual = scan.residual
    return scan.replies
  }
}
