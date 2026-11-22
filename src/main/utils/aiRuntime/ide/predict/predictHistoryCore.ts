/**
 * 预测历史摄取核心：从受限于配置根目录的 JSONL/文本文件增量提取提示并喂给本地预测器。
 * 默认不读取任何文件，只在调用方显式配置来源时运行，全程不访问网络。
 */

import fs from 'node:fs';

import type { NgramPredictor } from './ngramPredictCore';
import {
  createEmptyHistoryCursor,
  findHistoryCursorEntry,
  loadPredictHistoryCursor,
  resolveHistoryStart,
  savePredictHistoryCursor,
  upsertHistoryCursorEntry,
  type PredictHistoryCursorEntry,
  type PredictHistoryCursorState,
} from './predictHistoryCursorCore';
import {
  DEFAULT_HISTORY_PROMPT_CHARS,
  detectHistoryFormat,
  parseHistoryLine,
  type PredictHistorySource,
} from './predictHistoryParseCore';
import { clampHistoryNumber, readHistoryChunk, resolveHistoryPath } from './predictHistoryReadCore';
import {
  DEFAULT_HISTORY_MAX_FILE_BYTES,
  DEFAULT_HISTORY_MAX_LINES,
  HARD_HISTORY_MAX_FILE_BYTES,
  HARD_HISTORY_MAX_LINES,
  HARD_HISTORY_PROMPT_CHARS,
  type PredictHistoryIngestOptions,
  type PredictHistoryIngestResult,
  type PredictHistorySourceResult,
} from './predictHistoryTypes';

export {
  DEFAULT_HISTORY_MAX_FILE_BYTES,
  DEFAULT_HISTORY_MAX_LINES,
  type PredictHistoryDaemonOptions,
  type PredictHistoryIngestOptions,
  type PredictHistoryIngestResult,
  type PredictHistorySourceResult,
  type PredictHistorySourceStatus,
} from './predictHistoryTypes';
export type { PredictHistoryCursorEntry, PredictHistoryCursorState } from './predictHistoryCursorCore';

/** 单来源摄取上下文 */
interface IngestSourceContext {
  /** 来源 */
  source: PredictHistorySource;
  /** 根目录 */
  roots: string[];
  /** 预测器 */
  predictor: NgramPredictor;
  /** 当前游标 */
  cursor: PredictHistoryCursorState;
  /** 批次去重集合 */
  dedupe: Set<string>;
  /** 字节上限 */
  maxFileBytes: number;
  /** 行数上限 */
  maxLines: number;
  /** 字符上限 */
  maxPromptChars: number;
}

/**
 * 摄取单个历史来源。
 * @param context 摄取上下文
 * @returns 来源结果与待写入游标条目
 */
function ingestHistorySource(context: IngestSourceContext): {
  result: PredictHistorySourceResult;
  entry: PredictHistoryCursorEntry | null;
} {
  /** 原始路径 */
  const original = context.source.path;
  /** 安全路径 */
  const resolved = resolveHistoryPath(original, context.roots);
  if (!resolved) {
    return { result: { path: original, status: 'blocked', offset: 0, size: 0, ingested: 0, skipped: 0 }, entry: null };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    return { result: { path: resolved, status: 'missing', offset: 0, size: 0, ingested: 0, skipped: 0 }, entry: null };
  }
  if (!stat.isFile()) {
    return {
      result: { path: resolved, status: 'blocked', offset: 0, size: stat.size, ingested: 0, skipped: 0 },
      entry: null,
    };
  }
  /** 上次游标 */
  const previous = findHistoryCursorEntry(context.cursor, resolved);
  /** 增量起点 */
  const start = resolveHistoryStart(previous, stat);
  /** 读取结果 */
  let chunk: ReturnType<typeof readHistoryChunk>;
  try {
    chunk = readHistoryChunk({
      filePath: resolved,
      offset: start.offset,
      size: stat.size,
      maxFileBytes: context.maxFileBytes,
      maxLines: context.maxLines,
    });
  } catch {
    // info 读取失败不影响其它来源
    return {
      result: { path: resolved, status: 'error', offset: start.offset, size: stat.size, ingested: 0, skipped: 0 },
      entry: null,
    };
  }
  /** 本次摄取数 */
  let ingested = 0;
  /** 本次忽略数 */
  let skipped = chunk.skippedOversized ? 1 : 0;
  /** 文件格式 */
  const format = detectHistoryFormat(context.source);
  for (const line of chunk.lines) {
    /** 解析结果 */
    const parsed = parseHistoryLine(line, format, context.maxPromptChars);
    if (parsed.malformed || !parsed.prompt || context.dedupe.has(parsed.prompt)) {
      skipped += 1;
      continue;
    }
    context.dedupe.add(parsed.prompt);
    context.predictor.observe(parsed.prompt);
    ingested += 1;
  }
  /** 新偏移 */
  const offset = start.offset + chunk.consumedBytes;
  /** 累计摄取数 */
  const cumulative = (start.reset ? 0 : previous?.ingested ?? 0) + ingested;
  return {
    result: {
      path: resolved,
      status: ingested > 0 ? 'ingested' : 'unchanged',
      offset,
      size: stat.size,
      ingested,
      skipped,
    },
    entry: { path: resolved, offset, mtimeMs: stat.mtimeMs, size: stat.size, ingested: cumulative },
  };
}

/**
 * 从本地历史文件增量摄取提示并喂给预测器。
 * @param options 摄取选项
 * @returns 摄取结果
 */
export function ingestPredictHistory(options: PredictHistoryIngestOptions): PredictHistoryIngestResult {
  /** 字节上限 */
  const maxFileBytes = clampHistoryNumber({
    value: options.maxFileBytes,
    fallback: DEFAULT_HISTORY_MAX_FILE_BYTES,
    min: 1,
    max: HARD_HISTORY_MAX_FILE_BYTES,
  });
  /** 行数上限 */
  const maxLines = clampHistoryNumber({
    value: options.maxLines,
    fallback: DEFAULT_HISTORY_MAX_LINES,
    min: 1,
    max: HARD_HISTORY_MAX_LINES,
  });
  /** 字符上限 */
  const maxPromptChars = clampHistoryNumber({
    value: options.maxPromptChars,
    fallback: DEFAULT_HISTORY_PROMPT_CHARS,
    min: 1,
    max: HARD_HISTORY_PROMPT_CHARS,
  });
  /** 当前游标状态 */
  let cursor = options.cursorPath
    ? loadPredictHistoryCursor(options.cursorPath).state
    : createEmptyHistoryCursor();
  /** 批次去重集合 */
  const dedupe = new Set<string>();
  /** 各来源结果 */
  const sources: PredictHistorySourceResult[] = [];
  /** 累计摄取数 */
  let ingested = 0;
  /** 累计忽略数 */
  let skipped = 0;
  /** 是否存在容量截断 */
  let truncated = false;
  for (const source of options.sources) {
    /** 单来源结果 */
    const outcome = ingestHistorySource({
      source,
      roots: options.roots,
      predictor: options.predictor,
      cursor,
      dedupe,
      maxFileBytes,
      maxLines,
      maxPromptChars,
    });
    if (outcome.entry) {
      cursor = upsertHistoryCursorEntry(cursor, outcome.entry);
      if (outcome.entry.offset < outcome.result.size) {
        truncated = true;
      }
    }
    ingested += outcome.result.ingested;
    skipped += outcome.result.skipped;
    sources.push(outcome.result);
  }
  if (options.cursorPath) {
    savePredictHistoryCursor(options.cursorPath, cursor);
  }
  return { ingested, skipped, truncated, sources, cursor };
}
