/**
 * toolResultPreviewCore — 工具结果落盘预览纯核心（洋葱圈 Core 层）
 * 职责：生成头+尾预览、长行截断与落盘替换消息；
 * 结构化形态的正文由 toolResultRetentionCore 单独生成，本模块只负责文本预览口径。
 */

import { buildMiddleTruncateMeta, formatTruncateNotice } from './toolOutputMetaCore';
import { formatLocalRefNotice } from './localScratchCore';
import type { ToolResultShapeKind } from './toolResultShapeCore';
import { sliceMiddlePreviewSinglePass } from './toolResultTruncationCore';

/** 落盘预览头段字符预算 */
export const PERSIST_HEAD_CHARS = 20_000;

/** 落盘预览尾段字符预算 */
export const PERSIST_TAIL_CHARS = 20_000;

/** 头/尾单侧最大行数（超长单行不挤占对侧预算） */
export const PERSIST_SIDE_LINES = 500;

/** 长行上限（字符） */
export const LONG_LINE_MAX_CHARS = 400;

/** 长行保留长度（字符） */
export const LONG_LINE_KEEP_CHARS = 280;

/** 截断超长单行并附省略量与行号 */
export function capLongLine(line: string, lineNumber: number): string {
  if (line.length <= LONG_LINE_MAX_CHARS) {
    return line;
  }
  return `${line.slice(0, LONG_LINE_KEEP_CHARS)} …[+${line.length - LONG_LINE_KEEP_CHARS} chars: line ${lineNumber}]`;
}

/** 对整段正文逐行截断超长单行（行号按全文 1-based） */
function capLongLines(content: string): string {
  const lines = content.split('\n');
  return lines.map((line, index) => capLongLine(line, index + 1)).join('\n');
}

/** 取头部预览：字符预算 + 行数上限 + 长行截断 */
function takeHeadPreview(content: string): string {
  const clipped = content.slice(0, PERSIST_HEAD_CHARS);
  const lines = clipped.split('\n');
  const kept = lines.length <= PERSIST_SIDE_LINES ? lines : lines.slice(0, PERSIST_SIDE_LINES);
  return kept.map((line, index) => capLongLine(line, index + 1)).join('\n');
}

/** 取尾部预览：字符预算 + 行数上限 + 长行截断（行号按全文偏移） */
function takeTailPreview(content: string, totalLines: number): string {
  const clipped = content.slice(-PERSIST_TAIL_CHARS);
  const lines = clipped.split('\n');
  const kept = lines.length <= PERSIST_SIDE_LINES ? lines : lines.slice(-PERSIST_SIDE_LINES);
  const startLine = Math.max(1, totalLines - kept.length + 1);
  return kept.map((line, index) => capLongLine(line, startLine + index)).join('\n');
}

/**
 * 构建头+尾预览（中段省略）。
 * 头尾预算内仍对超长单行做截断（附行号），其余原样返回；
 * 超预算时保留头尾并在中段标注省略行数与字符数。
 */
export function buildMiddlePreview(content: string): { preview: string; notice: string } {
  if (content.length <= PERSIST_HEAD_CHARS + PERSIST_TAIL_CHARS) {
    // info 预算内也收口超长单行：避免一行独占输出（完整原文由落盘路径保留）
    return { preview: capLongLines(content), notice: '' };
  }
  // info 单遍核心：一次扫描原文得到头尾片段与总行数，避免对同一原文重复扫描
  const parts = sliceMiddlePreviewSinglePass({
    text: content,
    headChars: PERSIST_HEAD_CHARS,
    tailChars: PERSIST_TAIL_CHARS,
  });
  if (!parts) {
    return { preview: capLongLines(content), notice: '' };
  }
  const totalLines = parts.meta.originalLines;
  const head = takeHeadPreview(parts.head);
  const tail = takeTailPreview(parts.tail, totalLines);
  if (head.length + tail.length >= content.length) {
    return { preview: content, notice: '' };
  }
  const omittedChars = Math.max(0, content.length - head.length - tail.length);
  // info 元数据复用单遍行数，省略行数取元数据口径（头尾仅在有界片段内统计）
  const meta = buildMiddleTruncateMeta({
    original: content,
    head,
    tail,
    originalLines: totalLines,
  });
  const omittedLines = Math.max(0, totalLines - meta.keptLines);
  const marker = `\n\n[... ${omittedLines} lines (${omittedChars} chars) omitted ...]\n\n`;
  const notice = formatTruncateNotice(meta);
  return { preview: `${head}${marker}${tail}\n${notice}`, notice };
}

/** 落盘替换消息输入 */
export interface PersistedPreviewMessageInput {
  toolName: string;
  displayPath: string;
  originalSize: number;
  preview: string;
  localRef?: string | null;
  shape?: ToolResultShapeKind;
  retention?: string;
}

/** 构建落盘替换消息（含形态与保留策略，便于模型理解预览口径） */
export function formatPersistedPreviewMessage(input: PersistedPreviewMessageInput): string {
  return [
    '[Large tool result persisted]',
    `Tool: ${input.toolName}`,
    ...(input.shape ? [`Shape: ${input.shape}`] : []),
    ...(input.retention ? [`Retention: ${input.retention}`] : []),
    `Path: ${input.displayPath}`,
    `Original size: ${input.originalSize} chars`,
    ...(input.localRef ? [formatLocalRefNotice(input.localRef, input.originalSize)] : []),
    'Preview:',
    input.preview,
    '(Full output saved to the path above — use read to retrieve it instead of re-running the tool.)',
  ].join('\n');
}
