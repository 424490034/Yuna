import { resolveEvalLimits } from './evalLimitsCore';
import type {
  EvalCappedText,
  EvalOutputLimits,
  EvalTruncationMarker,
} from './evalTypes';

export { DEFAULT_EVAL_OUTPUT_LIMITS } from './evalLimitsCore';

// 计算文本的 UTF-8 字节数
function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

// 统计文本行数，空文本记为一行
function countLines(text: string): number {
  return text.split('\n').length;
}

// 按字节上限安全截断，避免切断多字节字符
function truncateUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0) {
    return '';
  }
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.length <= maxBytes) {
    return text;
  }
  let end = maxBytes;
  while (end > 0 && (buffer[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return buffer.subarray(0, end).toString('utf8');
}

// 生成显式截断标记文本
function buildMarker(omittedLines: number, omittedBytes: number): string {
  const parts: string[] = [];
  if (omittedLines > 0) {
    parts.push(`${omittedLines} lines`);
  }
  if (omittedBytes > 0) {
    parts.push(`${omittedBytes} bytes`);
  }
  return parts.length > 0
    ? `… [eval output truncated: ${parts.join(', ')} omitted]`
    : '… [eval output truncated]';
}

// 生成行/字节截断标记记录
function buildCapMarkers(omittedLines: number, omittedBytes: number): EvalTruncationMarker[] {
  const markers: EvalTruncationMarker[] = [];
  if (omittedLines > 0) {
    markers.push({ reason: 'lines', omittedLines, omittedBytes: 0, omittedItems: 0 });
  }
  if (omittedBytes > 0) {
    markers.push({ reason: 'bytes', omittedLines: 0, omittedBytes, omittedItems: 0 });
  }
  return markers;
}

// 按行数与字节数截断文本并保留显式标记
export function capEvalText(text: string, overrides?: Partial<EvalOutputLimits>): EvalCappedText {
  const limits = resolveEvalLimits(overrides);
  const originalBytes = utf8Bytes(text);
  const originalLines = countLines(text);
  if (originalLines <= limits.maxLines && originalBytes <= limits.maxBytes) {
    return { text, truncated: false, markers: [], originalBytes, originalLines };
  }

  const parts = text.split('\n');
  const lineCappedHead =
    parts.length > limits.maxLines ? parts.slice(0, limits.maxLines).join('\n') : text;
  let head = lineCappedHead;
  let omittedLines = Math.max(0, originalLines - countLines(head));
  let omittedBytes = Math.max(0, utf8Bytes(head) - limits.maxBytes);
  let marker = buildMarker(omittedLines, omittedBytes);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const headBudget = Math.max(0, limits.maxBytes - utf8Bytes(marker) - (head.length > 0 ? 1 : 0));
    if (utf8Bytes(head) <= headBudget) {
      break;
    }
    head = truncateUtf8(head, headBudget);
    omittedLines = Math.max(0, originalLines - countLines(head));
    omittedBytes = Math.max(0, utf8Bytes(lineCappedHead) - utf8Bytes(head));
    marker = buildMarker(omittedLines, omittedBytes);
  }

  const finalText = head.length > 0 ? `${head}\n${marker}` : marker;
  return {
    text: finalText,
    truncated: true,
    markers: buildCapMarkers(omittedLines, omittedBytes),
    originalBytes,
    originalLines,
  };
}
