/**
 * workspaceByteReadCore — 文件/附件大文本按字节区间读取的纯计算逻辑（无 IO / 无 Electron 依赖）。
 *
 * 职责：读取区间夹取、单次读取字节上限、UTF-8 字符边界校正，供 RPC 与预览复用。
 */

/** 单次区间读取缺省字节数（256KB，避免单次 JSON 载荷过大） */
export const BYTE_RANGE_DEFAULT_LENGTH = 256 * 1024;

/** 单次区间读取硬上限（2MB，请求更大区间自动截断） */
export const BYTE_RANGE_MAX_LENGTH = 2 * 1024 * 1024;

/** UTF-8 起始续字节最多跳过个数（一个字符最长 4 字节，续字节最多 3 个） */
const UTF8_MAX_CONTINUATION_SKIP = 3;

/** 区间读取请求参数（offset 起始字节；length/maxBytes 二选一） */
export interface ByteRangeInput {
  /** 起始字节偏移（缺省 0） */
  offset?: number;
  /** 期望读取字节数 */
  length?: number;
  /** 期望读取字节数别名（兼容预览 maxBytes 语义） */
  maxBytes?: number;
}

/** 区间解析结果 */
export interface ResolvedByteRange {
  /** 夹取后的起始偏移 */
  offset: number;
  /** 夹取后的读取字节数 */
  length: number;
  /** 区间结束位置（不含） */
  endExclusive: number;
  /** 请求长度是否被硬上限截断 */
  capped: boolean;
  /** 区间之后是否还有未返回字节 */
  hasMore: boolean;
}

/** UTF-8 边界校正结果（字节下标，end 不含） */
export interface Utf8AlignedRange {
  start: number;
  end: number;
}

/** 取有限非负整数（非法值回退 fallback） */
function toNonNegativeInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

/**
 * 解析读取区间：offset 夹到文件长度内，length 缺省按缺省值、超限按硬上限截断。
 * @param fileSize 文件总字节数
 * @param input 请求参数
 * @returns 可直接用于 read 的区间与截断标记
 */
export function resolveByteRange(fileSize: number, input: ByteRangeInput): ResolvedByteRange {
  const total = Math.max(0, Math.floor(fileSize));
  const offset = Math.min(total, toNonNegativeInt(input.offset, 0));
  const requested = toNonNegativeInt(input.length ?? input.maxBytes, BYTE_RANGE_DEFAULT_LENGTH);
  const capped = requested > BYTE_RANGE_MAX_LENGTH;
  const length = Math.min(capped ? BYTE_RANGE_MAX_LENGTH : requested, total - offset);
  const endExclusive = offset + length;
  return { offset, length, endExclusive, capped, hasMore: endExclusive < total };
}

/** 判断字节是否为 UTF-8 续字节（10xxxxxx） */
function isContinuationByte(byte: number): boolean {
  return byte >= 0x80 && byte <= 0xbf;
}

/** UTF-8 首字节对应的序列长度；非法首字节（含续字节）返回 0 */
export function utf8SequenceLength(lead: number): number {
  if (lead < 0x80) {
    return 1;
  }
  if (lead >= 0xc2 && lead <= 0xdf) {
    return 2;
  }
  if (lead >= 0xe0 && lead <= 0xef) {
    return 3;
  }
  if (lead >= 0xf0 && lead <= 0xf4) {
    return 4;
  }
  return 0;
}

/**
 * 将缓冲区前缀校正到 UTF-8 字符边界：
 * 跳过起始续字节（调用方传入了字符中间偏移），并裁掉超出 limit 或尾部不完整的序列。
 * @param buffer 原始字节
 * @param limit 允许返回的最大字节数（含）
 * @returns 起止下标（start 已跳过续字节，end 为最后一个完整字符之后）
 */
export function alignUtf8Prefix(buffer: Buffer, limit: number): Utf8AlignedRange {
  const max = Math.max(0, Math.min(limit, buffer.length));
  let start = 0;
  // info 起始偏移落在字符中间时，跳过续字节直到下一个首字节
  while (start < max && start < UTF8_MAX_CONTINUATION_SKIP && isContinuationByte(buffer[start])) {
    start += 1;
  }
  let cursor = start;
  let lastComplete = start;
  while (cursor < max) {
    const seqLength = utf8SequenceLength(buffer[cursor]);
    // info 非法首字节按单字节推进，避免整段读取失败
    if (seqLength <= 1) {
      cursor += 1;
      lastComplete = cursor;
      continue;
    }
    if (cursor + seqLength > max) {
      // info 序列跨越 limit：丢弃，交由下一次区间读取从该首字节重新开始
      break;
    }
    let valid = true;
    for (let i = 1; i < seqLength; i += 1) {
      if (!isContinuationByte(buffer[cursor + i])) {
        valid = false;
        break;
      }
    }
    if (!valid) {
      cursor += 1;
      lastComplete = cursor;
      continue;
    }
    cursor += seqLength;
    lastComplete = cursor;
  }
  return { start, end: lastComplete };
}

/** 将整个缓冲区校正到 UTF-8 字符边界（裁掉尾部不完整序列） */
export function alignUtf8Range(buffer: Buffer): Utf8AlignedRange {
  return alignUtf8Prefix(buffer, buffer.length);
}
