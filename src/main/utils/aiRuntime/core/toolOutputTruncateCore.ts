/**
 * toolOutputTruncateCore — 工具结果行/字节级截断纯核心（A13）
 *
 * 口径（蓝本 tui/tools/streaming-output.ts 等价移植）：
 * - 内联输出三限：3000 行 / 50KB UTF-8 字节 / 单行 512 字节列上限；
 * - artifact 落盘上限 16MiB + head 窗口 3MiB（余量成滚动尾窗，头尾采样非全文）；
 * - truncateHead/truncateTail 行+字节双限：整行保留（不劈开行）、
 *   行数先耗尽按行截断（truncatedBy='lines'）、字节先耗尽按字节截断（truncatedBy='bytes'）；
 * - truncateMiddle 头尾窗口 + 中段省略标记，头窗默认半预算、行数半上限；
 * - enforceInlineByteCap 最终防线：头 60% + 尾 25% 行边界保留，
 *   余 15% 留给省略标记与可选 `[raw output: artifact://<id>]` footer——
 *   模型可经 artifact URL 取全量；
 * - UTF-8 多字节边界截断永不劈开字符（头尾窗口、列上限同口径）。
 *
 * 与项目既有体系的两层边界：
 * - 本核心负责行/字节物理截断（工具结果边界，确定性收敛）；
 * - token 口径仍由 prompt/toolResultEviction 既有 token 预算体系承担（压缩前驱逐），
 *   两层串联各自独立判定：物理层不预判 token 结果，token 层不重复字节裁剪。
 * - artifact 落盘机制沿用 ide/chat/artifactOverflowCore（16MiB/3MiB 与本核心常量一致）。
 */

/** 默认内联输出最大行数 */
export const DEFAULT_MAX_LINES = 3000;

/** 默认内联输出 UTF-8 字节预算 */
export const DEFAULT_MAX_BYTES = 50 * 1024;

/** 默认单行 UTF-8 字节列上限 */
export const DEFAULT_MAX_COLUMN = 512;

/** artifact 落盘单文件上限（字节；0 = 不限制） */
export const ARTIFACT_DEFAULT_MAX_BYTES = 16 * 1024 * 1024;

/** artifact head 窗口字节（余量成为滚动尾窗） */
export const ARTIFACT_DEFAULT_HEAD_BYTES = 3 * 1024 * 1024;

/** 单省略字符（列上限/中段标记共用） */
const ELLIPSIS = '…';

/** 行分隔符 */
const NL = '\n';

/** 截断触发口径 */
export type TruncateBy = 'lines' | 'bytes' | 'middle';

/** 行+字节双限截断结果（保留量与触发口径一并上报，调用方可据此生成提示） */
export interface TruncationResult {
  /** 截断后内容（未截断时与输入一致） */
  content: string;
  /** 是否发生截断 */
  truncated: boolean;
  /** 触发口径（行数/字节/中段省略） */
  truncatedBy?: TruncateBy;
  /** 原始总行数（按换行计数） */
  totalLines: number;
  /** 原始总字节数（UTF-8） */
  totalBytes: number;
  /** 输出行数（截断时提供） */
  outputLines?: number;
  /** 输出字节数（截断时提供） */
  outputBytes?: number;
  /** 中段省略字节数（仅 truncateMiddle） */
  elidedBytes?: number;
  /** 中段省略行数（仅 truncateMiddle） */
  elidedLines?: number;
  /** 头窗保留行数（仅 truncateMiddle） */
  headLines?: number;
  /** 尾窗保留行数（仅 truncateMiddle） */
  tailLines?: number;
  /** 首行超字节上限标记（内容为空时置位） */
  firstLineExceedsLimit?: boolean;
}

/** 行+字节双限选项 */
export interface TruncationOptions {
  /** 最大行数（缺省 3000） */
  maxLines?: number;
  /** 最大字节数（缺省 50KB） */
  maxBytes?: number;
  /** truncateMiddle 头窗字节（缺省半预算） */
  maxHeadBytes?: number;
  /** truncateMiddle 头窗行数（缺省半上限） */
  maxHeadLines?: number;
}

/** 字节级截断结果 */
export interface ByteTruncationResult {
  /** 截断后文本 */
  text: string;
  /** 截断后 UTF-8 字节数 */
  bytes: number;
}

/** 统计文本换行数（线性扫描，不切分分配） */
function countNewlines(text: string): number {
  let count = 0;
  let pos = text.indexOf(NL);
  while (pos !== -1) {
    count += 1;
    pos = text.indexOf(NL, pos + 1);
  }
  return count;
}

/** 回退越过 UTF-8 连续字节（10xxxxxx）落到首字节 */
function findUtf8BoundaryBackward(buf: Buffer, cut: number): number {
  let i = Math.min(buf.length, Math.max(0, cut));
  if (i >= buf.length) return buf.length;
  while (i > 0 && (buf[i] & 0xc0) === 0x80) i -= 1;
  return i;
}

/** 前进越过 UTF-8 连续字节落到首字节 */
function findUtf8BoundaryForward(buf: Buffer, pos: number): number {
  let i = Math.max(0, pos);
  while (i < buf.length && (buf[i] & 0xc0) === 0x80) i += 1;
  return i;
}

/** 字节窗口截断（head 保前缀 / tail 保后缀；多字节边界安全） */
function truncateBytesWindowed(data: string, maxBytes: number, mode: 'head' | 'tail'): ByteTruncationResult {
  if (maxBytes <= 0) return { text: '', bytes: 0 };
  // info 快速路径：字符数不超预算时仍需确认 UTF-8 字节（多字节字符膨胀）
  if (data.length <= maxBytes) {
    const len = Buffer.byteLength(data, 'utf8');
    if (len <= maxBytes) return { text: data, bytes: len };
  }
  const window =
    mode === 'head'
      ? data.substring(0, Math.min(data.length, maxBytes))
      : data.substring(Math.max(0, data.length - maxBytes));
  const buf = Buffer.from(window, 'utf8');
  if (mode === 'head') {
    const end = findUtf8BoundaryBackward(buf, maxBytes);
    if (end <= 0) return { text: '', bytes: 0 };
    const slice = buf.subarray(0, end);
    return { text: slice.toString('utf8'), bytes: slice.length };
  }
  const startAt = Math.max(0, buf.length - maxBytes);
  const start = findUtf8BoundaryForward(buf, startAt);
  const slice = buf.subarray(start);
  return { text: slice.toString('utf8'), bytes: slice.length };
}

/**
 * 字节截断保尾部（UTF-8 边界安全）。
 * @param data 文本
 * @param maxBytes 字节预算
 */
export function truncateTailBytes(data: string, maxBytes: number): ByteTruncationResult {
  return truncateBytesWindowed(data, maxBytes, 'tail');
}

/**
 * 字节截断保头部（UTF-8 边界安全）。
 * @param data 文本
 * @param maxBytes 字节预算
 */
export function truncateHeadBytes(data: string, maxBytes: number): ByteTruncationResult {
  return truncateBytesWindowed(data, maxBytes, 'head');
}

/**
 * 单行列上限截断（UTF-8 字节口径；预留省略标记字节后按字符边界切，附省略号）。
 * @param line 单行文本
 * @param maxBytes 列上限字节（缺省 512）
 */
export function truncateLineBytes(
  line: string,
  maxBytes: number = DEFAULT_MAX_COLUMN,
): { text: string; wasTruncated: boolean } {
  if (Buffer.byteLength(line, 'utf8') <= maxBytes) {
    return { text: line, wasTruncated: false };
  }
  const head = truncateHeadBytes(line, Math.max(0, maxBytes - 3)).text;
  return { text: `${head}${ELLIPSIS}`, wasTruncated: true };
}

/** 构造未截断结果 */
function noTruncResult(content: string, totalLines: number, totalBytes: number): TruncationResult {
  return { content, truncated: false, totalLines, totalBytes };
}

/**
 * 头部截断（行+字节双限；整行保留，永不劈开行）。
 * 首行即超字节上限时返回空内容并置 firstLineExceedsLimit。
 * @param content 原始内容
 * @param options 行/字节上限
 */
export function truncateHead(content: string, options: TruncationOptions = {}): TruncationResult {
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const totalBytes = Buffer.byteLength(content, 'utf8');
  const totalLines = countNewlines(content) + 1;
  if (totalLines <= maxLines && totalBytes <= maxBytes) {
    return noTruncResult(content, totalLines, totalBytes);
  }
  let includedLines = 0;
  let bytesUsed = 0;
  let cutIndex = 0;
  let cursor = 0;
  let truncatedBy: 'lines' | 'bytes' = 'lines';
  while (includedLines < maxLines) {
    const nl = content.indexOf(NL, cursor);
    const lineEnd = nl === -1 ? content.length : nl;
    const sepBytes = includedLines > 0 ? 1 : 0;
    const remaining = maxBytes - bytesUsed - sepBytes;
    if (remaining < 0) {
      truncatedBy = 'bytes';
      break;
    }
    // info 快速拒绝：UTF-8 字节数 ≥ UTF-16 码元数，码元超预算则字节必超
    const lineCodeUnits = lineEnd - cursor;
    if (lineCodeUnits > remaining) {
      truncatedBy = 'bytes';
      if (includedLines === 0) {
        return {
          content: '',
          truncated: true,
          truncatedBy: 'bytes',
          totalLines,
          totalBytes,
          outputLines: 0,
          outputBytes: 0,
          firstLineExceedsLimit: true,
        };
      }
      break;
    }
    const lineBytes = Buffer.byteLength(content.slice(cursor, lineEnd), 'utf8');
    if (lineBytes > remaining) {
      truncatedBy = 'bytes';
      if (includedLines === 0) {
        return {
          content: '',
          truncated: true,
          truncatedBy: 'bytes',
          totalLines,
          totalBytes,
          outputLines: 0,
          outputBytes: 0,
          firstLineExceedsLimit: true,
        };
      }
      break;
    }
    bytesUsed += sepBytes + lineBytes;
    includedLines += 1;
    cutIndex = nl === -1 ? content.length : nl;
    if (nl === -1) break;
    cursor = nl + 1;
  }
  if (includedLines >= maxLines && bytesUsed <= maxBytes) {
    truncatedBy = 'lines';
  }
  return {
    content: content.slice(0, cutIndex),
    truncated: true,
    truncatedBy,
    totalLines,
    totalBytes,
    outputLines: includedLines,
    outputBytes: bytesUsed,
    firstLineExceedsLimit: false,
  };
}

/**
 * 尾部截断（行+字节双限；整行保留，永不劈开行）。
 * @param content 原始内容
 * @param options 行/字节上限
 */
export function truncateTail(content: string, options: TruncationOptions = {}): TruncationResult {
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const totalBytes = Buffer.byteLength(content, 'utf8');
  const totalLines = countNewlines(content) + 1;
  if (totalLines <= maxLines && totalBytes <= maxBytes) {
    return noTruncResult(content, totalLines, totalBytes);
  }
  let includedLines = 0;
  let bytesUsed = 0;
  let startIndex = content.length;
  let end = content.length;
  let truncatedBy: 'lines' | 'bytes' = 'lines';
  while (includedLines < maxLines) {
    const nl = content.lastIndexOf(NL, end - 1);
    const lineStart = nl === -1 ? 0 : nl + 1;
    const sepBytes = includedLines > 0 ? 1 : 0;
    const remaining = maxBytes - bytesUsed - sepBytes;
    if (remaining < 0) {
      truncatedBy = 'bytes';
      break;
    }
    const lineText = content.slice(lineStart, end);
    const lineBytes = Buffer.byteLength(lineText, 'utf8');
    if (lineBytes > remaining) {
      truncatedBy = 'bytes';
      break;
    }
    bytesUsed += sepBytes + lineBytes;
    includedLines += 1;
    startIndex = lineStart;
    if (nl === -1) break;
    // info 末行不计入换行分隔符（无后续行需要分隔）
    end = nl;
  }
  if (includedLines >= maxLines && bytesUsed <= maxBytes) {
    truncatedBy = 'lines';
  }
  return {
    content: content.slice(startIndex),
    truncated: true,
    truncatedBy,
    totalLines,
    totalBytes,
    outputLines: includedLines,
    outputBytes: bytesUsed,
    firstLineExceedsLimit: false,
  };
}

/**
 * 中段省略标记（0/1 行省略时按字节口径，否则按行数口径）。
 * @param elidedLines 省略行数
 * @param elidedBytes 省略字节数
 */
export function formatMiddleElisionMarker(elidedLines: number, elidedBytes: number): string {
  if (elidedLines <= 1) return `[…${elidedBytes}B elided…]`;
  return `[…${elidedLines}ln elided…]`;
}

/**
 * 中段省略截断（头窗 + 尾窗，中间以省略标记连接）。
 * 头窗缺省半预算半行数；预算退化时回退单侧截断。
 * @param content 原始内容
 * @param options 行/字节上限（含头窗拆分）
 */
export function truncateMiddle(content: string, options: TruncationOptions = {}): TruncationResult {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;
  const headBytes = options.maxHeadBytes ?? Math.floor(maxBytes / 2);
  const tailBytes = Math.max(0, maxBytes - headBytes);
  const headLines = options.maxHeadLines ?? Math.max(1, Math.floor(maxLines / 2));
  const tailLines = Math.max(0, maxLines - headLines);
  const totalBytes = Buffer.byteLength(content, 'utf8');
  const totalLines = countNewlines(content) + 1;
  if (totalBytes <= maxBytes && totalLines <= maxLines) {
    return noTruncResult(content, totalLines, totalBytes);
  }
  // info 预算退化：单侧预算为空时回退另一侧单向截断
  if (headBytes <= 0 || headLines <= 0) {
    return truncateTail(content, { maxBytes: tailBytes || maxBytes, maxLines: tailLines || maxLines });
  }
  if (tailBytes <= 0 || tailLines <= 0) {
    return truncateHead(content, { maxBytes: headBytes, maxLines: headLines });
  }
  const head = truncateHead(content, { maxBytes: headBytes, maxLines: headLines });
  const tail = truncateTail(content, { maxBytes: tailBytes, maxLines: tailLines });
  const headLinesKept = head.outputLines ?? 0;
  const tailLinesKept = tail.outputLines ?? 0;
  const headBytesKept = head.outputBytes ?? Buffer.byteLength(head.content, 'utf8');
  const tailBytesKept = tail.outputBytes ?? Buffer.byteLength(tail.content, 'utf8');
  // info 巨型首/末行无法用行窗口承载：该侧退化为纯字节窗口，另一侧保持行上限
  if (headLinesKept === 0 || head.firstLineExceedsLimit === true || tailLinesKept === 0) {
    const useByteHead = headLinesKept === 0 || head.firstLineExceedsLimit === true;
    const byteHead = useByteHead
      ? truncateHeadBytes(content, Math.min(headBytes, totalBytes))
      : { text: head.content, bytes: headBytesKept };
    const remainingBytes = Math.max(0, totalBytes - byteHead.bytes);
    const useByteTail = tailLinesKept === 0;
    const byteTail = useByteTail
      ? truncateTailBytes(content, Math.min(tailBytes, remainingBytes))
      : (() => {
          const limited = truncateTail(content, {
            maxBytes: Math.min(tailBytes, remainingBytes),
            maxLines: tailLines,
          });
          return { text: limited.content, bytes: limited.outputBytes ?? Buffer.byteLength(limited.content) };
        })();
    const actualHeadLines = useByteHead ? 1 : headLinesKept;
    const actualTailLines = useByteTail ? 1 : Math.min(tailLinesKept, tailLines);
    const elidedBytes = Math.max(0, totalBytes - byteHead.bytes - byteTail.bytes);
    if (elidedBytes === 0) {
      return noTruncResult(content, totalLines, totalBytes);
    }
    const marker = formatMiddleElisionMarker(0, elidedBytes);
    const composed = `${byteHead.text}\n${marker}\n${byteTail.text}`;
    return {
      content: composed,
      truncated: true,
      truncatedBy: 'middle',
      totalLines,
      totalBytes,
      outputLines: actualHeadLines + actualTailLines + 1,
      outputBytes: Buffer.byteLength(composed, 'utf8'),
      elidedLines: Math.max(0, totalLines - actualHeadLines - actualTailLines),
      headLines: actualHeadLines,
      tailLines: actualTailLines,
      elidedBytes,
      firstLineExceedsLimit: false,
    };
  }
  // info 行窗口已覆盖全量行（无中段可省）时视为未截断
  if (headLinesKept + tailLinesKept >= totalLines) {
    return noTruncResult(content, totalLines, totalBytes);
  }
  const elidedLines = totalLines - headLinesKept - tailLinesKept;
  // info 省略字节近似值（含窗口边界的换行分隔符；供提示足够精确）
  const elidedBytes = Math.max(0, totalBytes - headBytesKept - tailBytesKept);
  const marker = formatMiddleElisionMarker(elidedLines, elidedBytes);
  const composed = `${head.content}\n${marker}\n${tail.content}`;
  const markerBytes = Buffer.byteLength(marker, 'utf8');
  return {
    content: composed,
    truncated: true,
    truncatedBy: 'middle',
    totalLines,
    totalBytes,
    outputLines: headLinesKept + tailLinesKept + 1,
    outputBytes: headBytesKept + tailBytesKept + markerBytes + 2,
    elidedLines,
    elidedBytes,
    headLines: headLinesKept,
    tailLines: tailLinesKept,
    firstLineExceedsLimit: false,
  };
}

/** enforceInlineByteCap 选项 */
export interface InlineByteCapOptions {
  /** 内联字节预算（缺省 50KB） */
  maxBytes?: number;
  /**
   * 全文落盘回调（artifact 持久化注入面；返回 id 时追加
   * `[raw output: artifact://<id>]` footer，返回 undefined 表示落盘失败无 footer）。
   */
  saveArtifact?: (full: string) => string | undefined | Promise<string | undefined>;
}

/** 丢弃头窗末尾的半行（无换行符时原样保留） */
function trimHeadToLineBoundary(text: string): string {
  const idx = text.lastIndexOf(NL);
  return idx > 0 ? text.substring(0, idx) : text;
}

/** 丢弃尾窗开头的半行（无换行符时原样保留） */
function trimTailToLineBoundary(text: string): string {
  const idx = text.indexOf(NL);
  if (idx < 0 || idx === text.length - 1) return text;
  return text.substring(idx + 1);
}

/**
 * 构造 artifact footer（截断尾可见的取全量提示）。
 * @param artifactId artifact 编号
 */
export function formatArtifactFooter(artifactId: string): string {
  return `[raw output: artifact://${artifactId}]`;
}

/**
 * 工具结果内联字节上限最终防线。
 * 未超预算原样返回（常见路径零开销）；超预算保留头 60% + 尾 25%（行边界截断，
 * 多字节安全），余量留给省略标记与可选 artifact footer——截断尾可见取全量入口。
 * @param text 工具结果全文
 * @param options 预算与 artifact 落盘回调
 */
export async function enforceInlineByteCap(
  text: string,
  options?: InlineByteCapOptions,
): Promise<string> {
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  if (maxBytes <= 0) return text;
  const totalBytes = Buffer.byteLength(text, 'utf8');
  if (totalBytes <= maxBytes) return text;
  const head = trimHeadToLineBoundary(truncateHeadBytes(text, Math.floor(maxBytes * 0.6)).text);
  const tail = trimTailToLineBoundary(truncateTailBytes(text, Math.floor(maxBytes * 0.25)).text);
  const elidedBytes = Math.max(0, totalBytes - Buffer.byteLength(head, 'utf8') - Buffer.byteLength(tail, 'utf8'));
  const marker = `[…${elidedBytes}B elided…]`;
  let composed = `${head}\n${marker}\n${tail}`;
  // info 保存回调安全读取（options 缺省时无 artifact 落盘）
  const artifactId = await options?.saveArtifact?.(text);
  if (artifactId) {
    const sep = composed.endsWith(NL) ? '' : NL;
    composed += `${sep}${formatArtifactFooter(artifactId)}`;
  }
  return composed;
}
