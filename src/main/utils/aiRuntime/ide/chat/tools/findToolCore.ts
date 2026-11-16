/**
 * findToolCore — 语义检索（find）的执行层：一次实时扫描完成「关键词计数 → 文件排序 →
 * 分窗打分 → 行区间输出」。不建索引、不调用模型，结果可复现。
 *
 * 与 grep 的分工：grep 回答「这个字符串在哪」，find 回答「这个行为/概念实现在哪」。
 * find 先把全仓收敛到少量候选文件，再给出可直接 read 的行区间，避免把整棵树的内容命中
 * 一次性灌给模型。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { runRgSearchStreaming } from '../../../../nodeServer/server/ideAsync/searchRgCore';
import { DEFAULT_SEARCH_SETTINGS, toMaxFileSizeBytes, type SearchSettings } from '../../../../../../shared/ide/searchSettings';
import type { FindCascadeResult } from '../find/findCascadeCore';
import { runFindCascade } from '../find/findCascadeCore';
import type { FindJudge } from '../find/findJudgeRunner';
import { resolveAiRetrievalScope } from './aiRetrievalScopeCore';
import { GREP_RG_MAX_FILES_SCANNED } from './grepRgArgsCore';
import {
  countOccurrences,
  findIdf,
  findKeywords,
  findWindows,
  rankFindFiles,
  selectFindWindows,
  snippetFromWindow,
  splitFindLines,
  type FindWindow,
} from './findCore';

/** 单次 find 的墙钟预算（超时返回已得结果而非挂起） */
export const FIND_TIMEOUT_MS = 20_000;

/** 词法扫描命中的最大行数（护栏，防无界计数） */
export const FIND_SCAN_LINE_CAP = 200_000;

/** 单窗口字节上限（整行切分） */
export const FIND_WINDOW_BYTES = 8_192;

/** 每文件保留的窗口数上限 */
export const FIND_WINDOWS_PER_FILE = 24;

/** 参与正文读取的候选文件数上限 */
export const FIND_FILES_READ = 20;

/** 单文件读取字节上限（超出仅取前缀） */
export const FIND_FILE_MAX_BYTES = 2 * 1024 * 1024;

/** 单个命中展示的行区间数 */
export const FIND_RANGES_SHOWN = 3;

/** 命中阈值（相对词法相关度；低于此值视为噪声不上榜） */
export const FIND_THRESHOLD = 0.2;

/** 弱证据线（低于此值必须在报告里显式标注，防被当成确认结论） */
export const FIND_WEAK_SCORE = 0.4;

/** 展示的命中文件数上限（收敛输出，避免退化成内容倾倒） */
export const FIND_HITS_SHOWN = 12;

/** 默认返回命中文件数（与工具描述一致：default 20，最大 50） */
export const FIND_MAX_RESULTS_DEFAULT = 20;

/** 返回命中文件数硬上限 */
export const FIND_MAX_RESULTS_CAP = 50;

/** 归一返回命中数：非有限/非正数回退默认值，超过硬上限截断 */
export function normalizeFindMaxResults(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return FIND_MAX_RESULTS_DEFAULT;
  }
  return Math.min(FIND_MAX_RESULTS_CAP, Math.floor(value));
}

/** 摘要最大字符数 */
export const FIND_SNIPPET_CHARS = 160;

/** find 入参 */
export interface FindSearchInput {
  /** 工作区根绝对路径 */
  root: string;
  /** 自然语言描述（非正则） */
  query: string;
  /** 调用方补充的关键词（标识符/术语） */
  extraKeywords?: readonly string[];
  /** 检索范围：单个目录或文件（缺省为工作区根） */
  scopePath?: string;
  /** 返回命中文件数上限（默认 20，最大 50） */
  maxResults?: number;
  /** 用户搜索设置（排除项/忽略文件/符号链接/编码/文件大小上限） */
  searchSettings?: SearchSettings;
  /** 超时覆盖（毫秒；缺省 FIND_TIMEOUT_MS，供定向超时测试） */
  timeoutMs?: number;
  /** 命中阈值覆盖（0~1；缺省 0.2，来自 find 设置） */
  threshold?: number;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 判官（存在时走四阶段级联；缺省保持纯词法） */
  judge?: FindJudge;
}

/** 单个命中行区间 */
export interface FindHitRange {
  /** 起始行号（1 基） */
  start: number;
  /** 结束行号（1 基，含） */
  end: number;
  /** 相对词法相关度（0-1） */
  score: number;
  /** 该区间内最能代表查询的一行 */
  snippet: string;
}

/** 单个命中文件 */
export interface FindHit {
  /** 工作区相对路径（正斜杠） */
  rel: string;
  /** 相对词法相关度（0-1，相对本次最强候选） */
  score: number;
  /** 该文件总行数 */
  lines: number;
  /** 命中的关键词数 */
  keywordHits: number;
  /** 关键词总数 */
  keywordTotal: number;
  /** 展示用行区间（按得分降序，区间得分已按本文件最强窗口归一） */
  ranges: FindHitRange[];
}

/** 运行统计 */
export interface FindStats {
  /** 参与扫描的文件总数 */
  filesScanned: number;
  /** 实际读取正文的文件数 */
  filesRead: number;
  /** 读取的字节总数 */
  bytesRead: number;
  /** 是否发生截断（行数上限、覆盖度不完整或结果数上限） */
  truncated: boolean;
  /** 是否命中墙钟预算 */
  timedOut: boolean;
  /** 扫描耗时（毫秒） */
  elapsedMs: number;
  /** 进程级错误 */
  error?: string;
}

/** find 结果 */
export interface FindOutcome {
  /** 查询原文 */
  query: string;
  /** 实际参与排序的关键词 */
  keywords: string[];
  /** 命中阈值 */
  threshold: number;
  /** 命中列表（最强在前） */
  hits: FindHit[];
  /** 统计 */
  stats: FindStats;
  /** 模型可见报告 */
  text: string;
}

/** 正则转义（关键词按字面量参与交替匹配） */
function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 截取文件前缀（超限按行边界回退，避免半行） */
async function readTextPrefix(args: {
  /** 绝对路径 */
  absPath: string;
  /** 字节上限 */
  maxBytes: number;
}): Promise<{ text: string; bytes: number; truncated: boolean } | null> {
  let handle: fs.FileHandle | null = null;
  try {
    handle = await fs.open(args.absPath, 'r');
    const buffer = Buffer.alloc(args.maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, args.maxBytes, 0);
    if (bytesRead === 0) {
      return null;
    }
    const sliced = buffer.subarray(0, bytesRead);
    // info 二进制探测：前 8KB 出现 NUL 即判定非文本，跳过（与主流检索工具一致）
    if (sliced.subarray(0, Math.min(bytesRead, 8_192)).includes(0)) {
      return null;
    }
    let body = sliced;
    const truncated = bytesRead >= args.maxBytes;
    if (truncated) {
      const newlineAt = sliced.lastIndexOf(0x0a);
      if (newlineAt > 0) {
        body = sliced.subarray(0, newlineAt + 1);
      }
    }
    const text = new TextDecoder().decode(body);
    if (splitFindLines(text).every((line) => line.trim().length === 0)) {
      return null;
    }
    return { text, bytes: body.length, truncated };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** 解析检索范围：目录直接用；文件取其父目录 + 文件名 glob */
async function resolveFindScope(args: {
  /** 工作区根 */
  root: string;
  /** 入参范围 */
  scopePath?: string;
}): Promise<{ directory: string; pathGlobs?: string[] }> {
  const raw = args.scopePath?.trim();
  if (!raw || raw === '.' || raw === './') {
    return { directory: args.root };
  }
  const abs = path.isAbsolute(raw) ? raw : path.resolve(args.root, raw);
  try {
    const stat = await fs.stat(abs);
    if (stat.isDirectory()) {
      return { directory: abs };
    }
    if (stat.isFile()) {
      return { directory: path.dirname(abs), pathGlobs: [path.basename(abs)] };
    }
  } catch {
    // info 范围不存在：退回工作区根，由空结果说明而不是报错中断
  }
  return { directory: args.root };
}

/**
 * 一次实时扫描：用关键词交替正则跑一遍 rg，把每个文件每个关键词的出现次数折叠成计数。
 * 只统计命中行，内存占用与命中行数成正比而非与仓库体积成正比。
 */
async function scanKeywordCounts(args: {
  /** 检索目录 */
  directory: string;
  /** 精确位置 glob */
  pathGlobs?: string[];
  /** 关键词列表 */
  keywords: readonly string[];
  /** 用户搜索设置 */
  settings: SearchSettings;
  /** 取消信号 */
  signal: AbortSignal;
}): Promise<{
  perFileCounts: Map<string, number[]>;
  filesScanned: number;
  linesSeen: Map<string, number>;
  truncated: boolean;
  error?: string;
}> {
  const perFileCounts = new Map<string, number[]>();
  const linesSeen = new Map<string, number>();
  let filesScanned = 0;
  let truncated = false;
  const pattern = args.keywords.map(escapeRegexLiteral).join('|');

  const scope = resolveAiRetrievalScope(args.settings);
  const userMaxFileBytes = toMaxFileSizeBytes(scope.maxFileSizeMb);
  const maxFileSize =
    userMaxFileBytes === undefined
      ? FIND_FILE_MAX_BYTES
      : Math.min(userMaxFileBytes, FIND_FILE_MAX_BYTES);
  const result = await runRgSearchStreaming(
    {
      directory: args.directory,
      query: pattern,
      isRegex: true,
      matchCase: false,
      smartCase: false,
      includeHidden: scope.includeHidden,
      respectGitIgnore: scope.respectGitIgnore,
      respectGlobalIgnore: scope.respectGlobalIgnore,
      respectParentIgnore: scope.respectParentIgnore,
      followSymlinks: scope.followSymlinks,
      encoding: scope.encoding,
      ...(args.pathGlobs ? { pathGlobs: args.pathGlobs } : {}),
      exclude: scope.exclude,
      maxFileSize,
      maxResults: FIND_SCAN_LINE_CAP,
      maxFilesScanned: GREP_RG_MAX_FILES_SCANNED,
    },
    (event) => {
      if (event.type !== 'match') {
        return;
      }
      const filePath = event.match.filePath;
      let counts = perFileCounts.get(filePath);
      if (!counts) {
        counts = Array.from({ length: args.keywords.length }, () => 0);
        perFileCounts.set(filePath, counts);
      }
      linesSeen.set(filePath, (linesSeen.get(filePath) ?? 0) + 1);
      const line = event.match.preview.toLowerCase();
      for (let index = 0; index < args.keywords.length; index += 1) {
        counts[index] = (counts[index] ?? 0) + countOccurrences(line, args.keywords[index] ?? '');
      }
    },
    args.signal,
  );

  filesScanned = result.stats.filesScanned;
  truncated = result.stats.truncated;
  return { perFileCounts, filesScanned, linesSeen, truncated, error: result.error };
}

/** 归一化得分：除以本次调用的最大值，得到可比的相对相关度（最强项为 1） */
function normalizeByMax(values: readonly number[]): number {
  let max = 0;
  for (const value of values) {
    if (value > max) {
      max = value;
    }
  }
  return max > 0 ? max : 1;
}

/**
 * 语义检索主流程：关键词词法先验 → 候选排序 → 分窗打分 → 行区间报告。
 * 全程实时扫描，不读也不写任何索引。
 */
/** 把级联结果映射回既有 find 工具结果形状（文本/统计/命中） */
function cascadeToOutcome(input: FindSearchInput, cascade: FindCascadeResult): FindOutcome {
  const hits: FindHit[] = cascade.hits.map((hit) => ({
    rel: hit.rel,
    score: hit.contentScore,
    lines: hit.linesSeen,
    keywordHits: 0,
    keywordTotal: cascade.keywords.length,
    ranges: hit.ranges.map((range) => ({
      start: range.start,
      end: range.end,
      score: range.p,
      snippet: range.snippet,
    })),
  }));
  const stats: FindStats = {
    filesScanned: cascade.stats.listed,
    filesRead: cascade.stats.filesRead,
    bytesRead: cascade.stats.fileBytes,
    // 级联覆盖度不完整或结果数被 max_results 截断时标记截断
    truncated: cascade.coverage === 'partial' || cascade.totalHits > cascade.hits.length,
    timedOut: cascade.timeout !== undefined,
    elapsedMs: cascade.stats.elapsedMs,
    ...(cascade.stats.failures.length > 0 ? { error: cascade.stats.failures[0] } : {}),
  };
  return {
    query: input.query,
    keywords: cascade.keywords,
    threshold: cascade.threshold,
    hits,
    stats,
    text: cascade.text,
  };
}

/**
 * find 入口：带 judge 时走四阶段级联；judge 不可用/失败/超时回退纯词法结果。
 * @param input 检索入参
 * @returns 既有 find 工具结果形状
 */
export async function runFind(input: FindSearchInput): Promise<FindOutcome> {
  // info 调用方已取消：直接拒绝，不能降级成词法结果冒充完成
  if (input.signal?.aborted) {
    throw input.signal.reason ?? new Error('aborted');
  }
  if (!input.judge) {
    return runLexicalFind(input);
  }
  // info 记录最后一个阶段，截止报错时指出停在哪一步
  let phase = 'lexical scan';
  // info 显式预算持有独立信号，便于把截止与调用方取消分开判断
  const deadline =
    input.timeoutMs && input.timeoutMs > 0 ? AbortSignal.timeout(input.timeoutMs) : undefined;
  let cascade: FindCascadeResult;
  try {
    cascade = await runFindCascade({
      root: input.root,
      query: input.query,
      extraKeywords: input.extraKeywords ?? [],
      searchSettings: input.searchSettings ?? DEFAULT_SEARCH_SETTINGS,
      maxResults: normalizeFindMaxResults(input.maxResults),
      ...(input.threshold !== undefined ? { threshold: input.threshold } : {}),
      ...(input.scopePath ? { scopePath: input.scopePath } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
      ...(deadline ? { deadline } : {}),
      judge: input.judge,
      onProgress: (message) => {
        phase = message;
      },
    });
  } catch (error) {
    // info 调用方取消与截止超时分开：取消沿用原始原因，截止给出可操作说明
    if (input.signal?.aborted) {
      throw input.signal.reason ?? error;
    }
    if (deadline?.aborted || isAbortLikeError(error)) {
      throw new Error(
        `find timed out at "${phase}", before any hit was verified. Narrow \`path\` to a smaller tree, or use grep.`,
      );
    }
    const lexical = await runLexicalFind(input);
    const reason = error instanceof Error ? error.message : String(error);
    return {
      ...lexical,
      text: `judge failed (${reason}) — lexical fallback\n\n${lexical.text}`,
    };
  }
  // info 截止切断了验证且一个命中都没留下：这不算“无命中”，直接报错并提示缩小范围
  if (cascade.timeout && cascade.hits.length === 0) {
    throw new Error(
      `find timed out at "${phase}" with ${cascade.timeout.verified} of ${cascade.timeout.passages} passages verified, before any hit was verified. Narrow \`path\` to a smaller tree, or use grep.`,
    );
  }
  if (cascade.coverage !== 'unavailable') {
    return cascadeToOutcome(input, cascade);
  }
  const lexical = await runLexicalFind(input);
  return {
    ...lexical,
    text: `judge unavailable — lexical fallback\n\n${lexical.text}`,
  };
}

/** 判断错误是否由中止/截止引起（无自定义错误类时的统一口径） */
function isAbortLikeError(error: unknown): boolean {
  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      return true;
    }
    return /abort|timed out|timeout/i.test(error.message);
  }
  return false;
}

/** 纯词法 find 实现（judge 不可用或未配置时的回退路径） */
export async function runLexicalFind(input: FindSearchInput): Promise<FindOutcome> {
  const startedAt = Date.now();
  const settings = input.searchSettings ?? DEFAULT_SEARCH_SETTINGS;
  // info 词法回退与级联同口径：阈值优先取调用方配置
  const threshold = input.threshold ?? FIND_THRESHOLD;
  const keywords = findKeywords(input.query, input.extraKeywords ?? []);
  const baseStats: FindStats = {
    filesScanned: 0,
    filesRead: 0,
    bytesRead: 0,
    truncated: false,
    timedOut: false,
    elapsedMs: 0,
  };
  if (keywords.length === 0) {
    return {
      query: input.query,
      keywords,
      threshold,
      hits: [],
      stats: { ...baseStats, elapsedMs: Date.now() - startedAt },
      text:
        `no hits for "${input.query}" (τ ${threshold.toFixed(2)}) — ` +
        'the query yielded no usable keywords; describe the behavior with concrete terms or use grep.',
    };
  }

  const controller = new AbortController();
  let timedOut = false;
  // info 超时覆盖仅供定向测试与内部调用，缺省保持既有时长
  const timeoutMs =
    typeof input.timeoutMs === 'number' && input.timeoutMs > 0 ? input.timeoutMs : FIND_TIMEOUT_MS;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = (): void => controller.abort();
  input.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const scope = await resolveFindScope({
      root: input.root,
      ...(input.scopePath ? { scopePath: input.scopePath } : {}),
    });
    const scan = await scanKeywordCounts({
      directory: scope.directory,
      ...(scope.pathGlobs ? { pathGlobs: scope.pathGlobs } : {}),
      keywords,
      settings,
      signal: controller.signal,
    });

    // info 计数键从绝对路径转为工作区相对路径（正斜杠），保证输出可直接被 read 使用
    const relativeCounts = new Map<string, number[]>();
    const relativeLines = new Map<string, number>();
    for (const [absPath, counts] of scan.perFileCounts) {
      const rel = path.relative(input.root, absPath).replace(/\\/g, '/');
      relativeCounts.set(rel, counts);
      relativeLines.set(rel, scan.linesSeen.get(absPath) ?? 0);
    }

    const candidates = rankFindFiles({
      keywords,
      perFileCounts: relativeCounts,
      filesScanned: Math.max(scan.filesScanned, relativeCounts.size),
      limit: Math.max(FIND_FILES_READ, 128),
    });
    const weights = findIdf({
      keywords,
      perFileCounts: relativeCounts,
      filesScanned: Math.max(scan.filesScanned, relativeCounts.size),
    });

    // info 只读前 N 个候选：find 的收益来自收敛，读全仓会退化成更慢的 grep
    // info 读取改为并行（与级联并行读取同口径），避免 20 个大文件串行拖慢单次 find
    const toRead = candidates.slice(0, FIND_FILES_READ);
    const readOutcomes = await Promise.all(
      toRead.map(async (candidate) => {
        const absPath = path.resolve(input.root, candidate.rel);
        const read = await readTextPrefix({ absPath, maxBytes: FIND_FILE_MAX_BYTES });
        if (!read) {
          return null;
        }
        const windows = findWindows({
          text: read.text,
          windowBytes: FIND_WINDOW_BYTES,
          keywords,
          weights,
        });
        const selected = selectFindWindows({ windows, limit: FIND_WINDOWS_PER_FILE });
        return {
          rel: candidate.rel,
          lines: splitFindLines(read.text).length,
          windows: selected,
          bytes: read.bytes,
        };
      }),
    );
    const pending = readOutcomes.filter(
      (entry): entry is { rel: string; lines: number; windows: FindWindow[]; bytes: number } =>
        entry !== null,
    );
    const bytesRead = pending.reduce((acc, entry) => acc + entry.bytes, 0);

    // info 文件得分按「本次最强候选」归一：分数是相对词法相关度，不是概率。
    // info 分母取全部候选而非仅已读取的，否则榜首文件本身不完整时会把所有分数虚高到 1.00
    const fileDivisor = normalizeByMax(candidates.map((candidate) => candidate.score));

    const hits: FindHit[] = [];
    for (const entry of pending) {
      const rawScore = candidates.find((candidate) => candidate.rel === entry.rel)?.score ?? 0;
      const score = Math.round((rawScore / fileDivisor) * 100) / 100;
      if (score < threshold) {
        continue;
      }
      // info 区间得分按「本文件最强窗口」归一：这样文件级得分（可能来自文件名命中）
      // info 与窗口级得分不会因跨文件比较而互相抹掉，强文件不会被弱内容窗口整份丢弃
      const windowDivisor = normalizeByMax(entry.windows.map((window) => window.score));
      const ranges: FindHitRange[] = entry.windows
        .map((window) => ({
          start: window.start,
          end: window.end,
          score: Math.round((window.score / windowDivisor) * 100) / 100,
          snippet: snippetFromWindow({
            window,
            keywords,
            weights,
            maxChars: FIND_SNIPPET_CHARS,
          }),
        }))
        .filter((range) => range.score >= threshold)
        .sort((a, b) => b.score - a.score || a.start - b.start)
        .slice(0, FIND_RANGES_SHOWN);
      if (ranges.length === 0) {
        continue;
      }
      const counts = relativeCounts.get(entry.rel) ?? [];
      hits.push({
        rel: entry.rel,
        score,
        lines: entry.lines,
        keywordHits: counts.filter((count) => count > 0).length,
        keywordTotal: keywords.length,
        ranges,
      });
    }
    hits.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
    const maxResults = normalizeFindMaxResults(input.maxResults);
    const shown = hits.slice(0, maxResults);

    const stats: FindStats = {
      filesScanned: scan.filesScanned,
      filesRead: pending.length,
      bytesRead,
      truncated: scan.truncated,
      timedOut,
      elapsedMs: Date.now() - startedAt,
      ...(scan.error ? { error: scan.error } : {}),
    };
    return {
      query: input.query,
      keywords,
      threshold,
      hits: shown,
      stats,
      text: (() => {
        const report = formatFindReport({ query: input.query, keywords, hits: shown, stats, threshold });
        // info 命中数被显式上限截断：附提示，避免模型误判已看全部
        const truncatedNote =
          hits.length <= maxResults
            ? ''
            : `\n(showing first ${maxResults} hits of ${hits.length}; narrow the query or raise max_results)`;
        // info 只读取前 N 个词法候选：显式声明阅读覆盖面，避免误判全仓已看全
        const coverageNote =
          candidates.length > toRead.length
            ? `\n(read top ${toRead.length} of ${candidates.length} keyword candidates; other files may still match)`
            : '';
        return `${report}${truncatedNote}${coverageNote}`;
      })(),
    };
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener('abort', onAbort);
  }
}

/** 渲染模型可见报告（最强在前；分数明确标注为词法相关度而非概率） */
export function formatFindReport(args: {
  /** 查询原文 */
  query: string;
  /** 实际关键词 */
  keywords: string[];
  /** 命中列表 */
  hits: readonly FindHit[];
  /** 统计 */
  stats: FindStats;
  /** 命中阈值（缺省 0.2） */
  threshold?: number;
}): string {
  const { hits, stats } = args;
  // info 阈值仅用于展示，未显式传入时沿用内置值
  const threshold = args.threshold ?? FIND_THRESHOLD;
  const out: string[] = [];
  if (hits.length === 0) {
    out.push(`no hits for "${args.query}" (τ ${threshold.toFixed(2)})`);
    out.push(
      'No file carried enough of these keywords. This is not proof of absence: widen the description, add grep_keywords, or use grep.',
    );
  } else {
    out.push(
      `${hits.length} hit(s) for "${args.query}" (τ ${threshold.toFixed(2)}, lexical relevance), strongest first`,
    );
    out.push('');
    for (const hit of hits) {
      const weak = hit.score < FIND_WEAK_SCORE ? '  weak evidence' : '';
      out.push(
        `${hit.rel}  ${hit.score.toFixed(2)}  ${hit.lines} lines · kw ${hit.keywordHits}/${hit.keywordTotal}${weak}`,
      );
      for (const range of hit.ranges) {
        const span = range.start === range.end ? String(range.start) : `${range.start}-${range.end}`;
        out.push(`  ${hit.rel}:${span}  ${range.score.toFixed(2)}  ${range.snippet}`);
      }
    }
    if (hits.every((hit) => hit.score < FIND_WEAK_SCORE)) {
      out.push('');
      out.push('all hits are below the weak-evidence line — widen the description or confirm with grep');
    }
  }
  const notes: string[] = [
    `scanned ${stats.filesScanned} files · read ${stats.filesRead} files (${formatFindBytes(stats.bytesRead)}) · ${stats.elapsedMs}ms`,
  ];
  if (stats.timedOut) {
    notes.push('timed out — results INCOMPLETE, not proof of absence');
  }
  if (stats.truncated) {
    notes.push('scan truncated by line cap — results INCOMPLETE');
  }
  if (stats.error) {
    notes.push(`scan error: ${stats.error}`);
  }
  notes.push('score is lexical relevance for ranking, NOT a probability');
  if (hits.length > 0) {
    notes.push('range score is strength within its own file (1.00 = that file\'s best region)');
  }
  out.push('');
  out.push(notes.join(' · '));
  return out.join('\n');
}

/** 人类可读字节数 */
export function formatFindBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes}B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)}KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

