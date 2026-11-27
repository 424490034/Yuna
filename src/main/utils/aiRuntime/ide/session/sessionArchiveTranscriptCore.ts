/**
 * archive 转录查看核心
 *
 * 口径：
 * - 默认从文件末尾反向读取预算窗口，保留最近轮次；
 * - 显式正向轮次（数字或非负区间）从文件头有界扫描；
 * - 缺失/损坏/多义 id 抛稳定错误码，不返回伪造数据。
 */

import {
  buildTranscriptTurns,
  selectTranscriptTurns,
} from './sessionArchiveTranscriptBuild';
import { resolveArchiveTranscriptFile } from './sessionArchiveTranscriptReader';
import {
  MAX_FORWARD_SCAN_BYTES,
  scanArchiveTranscriptEntries,
} from './sessionArchiveTranscriptScan';
import { renderArchiveTranscript } from './sessionArchiveTranscriptRender';
import {
  DEFAULT_TRANSCRIPT_BUDGET,
  MAX_TRANSCRIPT_BUDGET,
  MIN_TRANSCRIPT_BUDGET,
  type ArchiveTranscriptInput,
  type ArchiveTranscriptView,
  type TranscriptTurns,
} from './sessionArchiveTranscriptTypes';
import { SessionPackError } from './sessionPackTypes';

/** 反向扫描的最少字节数（保证最后一轮完整） */
const MIN_SCAN_BYTES = 64 * 1024;

/** 每个预算字符对应的原始 JSONL 字节估值 */
const RAW_BYTES_PER_CHAR = 16;

/** 扫描计划 */
interface ScanPlan {
  /** 扫描方向 */
  direction: 'forward' | 'reverse';
  /** 最大读取字节数 */
  maxScanBytes: number;
  /** 收集到指定用户轮数后停止 */
  stopAfterUserTurns?: number;
}

/** 归一预算 */
function normalizeBudget(value: number | undefined): number {
  if (value === Number.POSITIVE_INFINITY) {
    return Number.POSITIVE_INFINITY;
  }
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_TRANSCRIPT_BUDGET;
  }
  return Math.min(MAX_TRANSCRIPT_BUDGET, Math.max(MIN_TRANSCRIPT_BUDGET, Math.floor(value)));
}

/** 是否显式选择非负轮次（走正向扫描） */
function isForwardSelection(turns: TranscriptTurns | undefined): boolean {
  if (turns === undefined) {
    return false;
  }
  const from = typeof turns === 'number' ? turns : turns[0];
  const to = typeof turns === 'number' ? turns : turns[1];
  return from >= 0 && to >= 0;
}

/** 正向扫描的停轮数（多读一轮用于判定边界） */
function forwardStopTurns(turns: TranscriptTurns | undefined): number | undefined {
  if (turns === undefined) {
    return undefined;
  }
  const to = typeof turns === 'number' ? turns : Math.max(turns[0], turns[1]);
  return Math.max(1, Math.floor(to) + 1);
}

/** 反向扫描的停轮数（负数绝对值即倒数轮数） */
function reverseStopTurns(turns: TranscriptTurns | undefined): number | undefined {
  if (turns === undefined) {
    return undefined;
  }
  const values = typeof turns === 'number' ? [turns] : turns;
  const negatives = values.filter((value) => value < 0).map((value) => Math.abs(Math.floor(value)));
  return negatives.length > 0 ? Math.max(...negatives) : undefined;
}

/** 生成扫描计划 */
function planScan(input: {
  turns: TranscriptTurns | undefined;
  budget: number;
  fileSize: number;
  headerEnd: number;
}): ScanPlan {
  const remaining = Math.max(0, input.fileSize - input.headerEnd);
  if (isForwardSelection(input.turns)) {
    const stop = forwardStopTurns(input.turns);
    return {
      direction: 'forward',
      maxScanBytes: Math.min(remaining, MAX_FORWARD_SCAN_BYTES),
      ...(stop !== undefined ? { stopAfterUserTurns: stop } : {}),
    };
  }
  const cap = Number.isFinite(input.budget)
    ? Math.min(MAX_FORWARD_SCAN_BYTES, Math.max(MIN_SCAN_BYTES, input.budget * RAW_BYTES_PER_CHAR))
    : remaining;
  const stop = reverseStopTurns(input.turns);
  return {
    direction: 'reverse',
    maxScanBytes: Math.min(remaining, cap),
    ...(stop !== undefined ? { stopAfterUserTurns: stop } : {}),
  };
}

/**
 * 读取预算转录视图
 *
 * @param input 会话 id、存储根、工作区、级别、预算与轮次
 * @returns 有界转录视图
 */
export async function readArchiveTranscript(
  input: ArchiveTranscriptInput,
): Promise<ArchiveTranscriptView> {
  const resolved = await resolveArchiveTranscriptFile({
    id: input.id,
    sessionsRoot: input.sessionsRoot,
    ...(input.workspaceKey ? { workspaceKey: input.workspaceKey } : {}),
  });
  const budget = normalizeBudget(input.budget);
  const plan = planScan({
    turns: input.turns,
    budget,
    fileSize: resolved.sizeBytes,
    headerEnd: resolved.headerEnd,
  });
  const scan = await scanArchiveTranscriptEntries({
    file: resolved.file,
    headerVersion: resolved.header.version,
    headerEnd: resolved.headerEnd,
    sizeBytes: resolved.sizeBytes,
    direction: plan.direction,
    maxScanBytes: plan.maxScanBytes,
    ...(plan.stopAfterUserTurns !== undefined
      ? { stopAfterUserTurns: plan.stopAfterUserTurns }
      : {}),
  });
  if (scan.entries.length === 0 && scan.corruptLines > 0) {
    throw new SessionPackError(
      'ARCHIVE_TRANSCRIPT_INVALID',
      `会话正文损坏，无法解析任何记录：${resolved.file}`,
    );
  }
  const turns = buildTranscriptTurns({
    entries: scan.entries,
    direction: plan.direction,
    truncated: scan.truncated,
  });
  const selected = selectTranscriptTurns(turns, input.turns);
  const rendered = renderArchiveTranscript({
    turns: selected,
    title: resolved.header.title || resolved.header.threadId,
    detail: input.detail ?? 'auto',
    budget,
    truncated: plan.direction === 'reverse' && scan.truncated,
  });
  return {
    threadId: resolved.header.threadId,
    file: resolved.file,
    title: resolved.header.title || resolved.header.threadId,
    turns: rendered.turns,
    records: rendered.records,
    omitted: rendered.omitted,
    detail: rendered.detail,
    text: rendered.text,
    truncated: scan.truncated,
    bytesRead: scan.bytesRead,
    totalBytes: resolved.sizeBytes,
    estimatedTokens: Math.ceil(rendered.text.length / 4),
    corruptLines: scan.corruptLines,
  };
}
