/**
 * editIntegration — edit_file / write_file 的编辑机制接线
 * 把 hashline 段头（内容哈希 + 行锚）校验、阈值阶梯模糊匹配、编辑会话快照的
 * seen-lines 溯源与 no-op 守卫接到真实编辑分支上。
 */

import {
  EditStore,
  anchorWithinFile,
  fileHash,
  isAnchorSeen,
  payloadHash,
  seenLinesFromBody,
  type NoopOutcome,
} from './editStoreCore';
import {
  EditProtocolError,
  parseHashlineHeader,
  parseLineRef,
  parseRangePutOp,
  validateLineRef,
  verifyHashlineSection,
} from './hashlineCore';
import {
  FALLBACK_THRESHOLD,
  SEQUENCE_FUZZY_THRESHOLD,
  selectFuzzyCandidate,
  similarity,
  type FuzzyCandidate,
  type FuzzyStage,
} from './fuzzyMatch';
import {
  currentToolStateScopeKey,
  isToolConversationScopeUnderThread,
  toolConversationScopeThreadId,
} from '../toolConversationScopeCore';

/** 编辑会话存储分桶上限（防长进程内按线程无界增长） */
const EDIT_STORE_BUCKETS = 64;

/** 会话存储分桶键：工具会话作用域 + 线程 + 工作区（主轮/子代理/advisor 快照互不共享） */
export function editStoreBucket(
  threadId: string | undefined,
  workspaceRoot: string | undefined,
): string {
  return `${currentToolStateScopeKey(threadId)}\u0002${threadId ?? ''}\u0002${workspaceRoot ?? ''}`;
}

/** 回收单个工具会话作用域的编辑会话存储（advisor 结束/作用域销毁联动） */
export function disposeEditStoresForScope(scopeKey: string): void {
  const prefix = `${scopeKey}\u0002`;
  for (const key of [...editStores.keys()]) {
    if (key.startsWith(prefix)) {
      editStores.delete(key);
    }
  }
}

/** 回收线程下全部作用域的编辑会话存储（线程删除联动） */
export function disposeEditStoresForThread(threadId: string): void {
  for (const key of [...editStores.keys()]) {
    const scopeKey = key.slice(0, key.indexOf('\u0002'));
    if (
      toolConversationScopeThreadId(scopeKey) === threadId ||
      isToolConversationScopeUnderThread(scopeKey, threadId)
    ) {
      editStores.delete(key);
    }
  }
}

/** 分桶缓存（插入序近似 LRU） */
const editStores = new Map<string, EditStore>();

/** 取（或创建）分桶对应的编辑会话存储 */
export function editStoreFor(bucket: string): EditStore {
  const key = bucket === '' ? 'default' : bucket;
  const existing = editStores.get(key);
  if (existing) {
    return existing;
  }
  const created = new EditStore();
  editStores.set(key, created);
  while (editStores.size > EDIT_STORE_BUCKETS) {
    const oldest = editStores.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    editStores.delete(oldest);
  }
  return created;
}

/** 登记 read_file 展示过的全文版本与行窗口，返回内容标签（段头链路数据源） */
export function registerReadSeen(
  store: EditStore,
  path: string,
  text: string,
  seenLines: readonly number[],
): string {
  return store.record(path, text, seenLines);
}

/** 登记写/编辑后的新版本，返回新内容标签（供后续段头复用） */
export function registerEditSnapshot(store: EditStore, path: string, text: string): string {
  return store.record(path, text);
}

/** 记录一次编辑 payload 身份（连续 no-op 升级计数的数据源） */
export function checkEditNoop(
  store: EditStore,
  path: string,
  oldString: string,
  newString: string,
): NoopOutcome {
  return store.recordNoop(path, payloadHash(`${oldString}\u0000${newString}`));
}

/** 编辑生效后重置该路径的 no-op 计数 */
export function resetEditNoop(store: EditStore, path: string): void {
  store.resetNoop(path);
}

/** 行锚前缀（`   12|content` / `12:content` / `*20-30: …` 形态） */
const LINE_PREFIX_RE = /^[ \t]*(\d+(?:-\d+)?)\s*[|:]/;
/** 纯行号引用（可带 `>`/`+`/`-`/`*` 装饰前缀） */
const BARE_LINE_REF_RE = /^\s*[>+\-*]*\s*\d+\s*$/;
/** 带装饰前缀的裸行号（无前缀的纯数字仍按字面文本匹配，避免误伤合法内容） */
const DECORATED_LINE_REF_RE = /^\s*[>+\-*]\s*\d+/;

/** 载荷行锚归一为 seen-lines 反解口径（`N|` → `N:`） */
function canonicalizeLinePrefixes(body: string): string {
  return body.replace(new RegExp(LINE_PREFIX_RE.source, 'gm'), '$1:');
}

/** 剥除载荷行的行锚前缀，还原用于匹配的正文 */
function stripLineAnchors(body: string): string {
  return body
    .split('\n')
    .map((line) => line.replace(LINE_PREFIX_RE, ''))
    .join('\n');
}

/** 范围编辑计划（`PUT N.=M:` 闭区间替换：regionText 为区间原文，bodyLines 为替换体） */
export interface RangeEditPlan {
  /** 闭区间起始行（1 基，含） */
  start: number;
  /** 闭区间结束行（1 基，含） */
  end: number;
  /** 替换体行（已剥除 `+` 前缀） */
  bodyLines: string[];
  /** 区间原文（用于 no-op 与审计） */
  regionText: string;
}

/** 行锚解析结果：ok=true 时 oldString 为用于匹配的正文，或 rangeEdit 为范围替换计划 */
export type AnchorResolution =
  | { ok: true; oldString: string }
  | { ok: true; rangeEdit: RangeEditPlan }
  | { ok: false; message: string };

/** 范围编辑错误统一话术（携带 errorKind，便于模型编程识别） */
function rangeErrorMessage(kind: string, message: string): { ok: false; message: string } {
  return { ok: false, message: `error: [errorKind=${kind}] ${message}` };
}

/**
 * hashline 段头与行锚校验：
 * - 首行为 `[path#TAG]` 段头时比对当前全文哈希，不等即按成因回传补救话术；
 *   随后校验载荷行锚落在文件范围内且是本会话展示过的行（seen-lines 溯源）；
 * - 带装饰前缀的裸行号解析为行锚，取该行原文参与匹配；
 * - 其余情形原样透传，不影响既有的精确/容差匹配路径。
 */
export function resolveEditAnchor(input: {
  oldString: string;
  fileText: string;
  path: string;
  store: EditStore;
}): AnchorResolution {
  const fileLines = input.fileText.split('\n');
  const rawLines = input.oldString.split('\n');
  const headerLine = rawLines[0] ?? '';
  const header = parseHashlineHeader(headerLine);
  let body = input.oldString;
  // info 范围操作必须带段头：无段头的 PUT 载荷直接判 missing_tag
  if (!header && headerLine.trim().startsWith('PUT ')) {
    return rangeErrorMessage(
      'missing_tag',
      `PUT range edit requires a [path#TAG] section header for ${input.path}`,
    );
  }
  if (header) {
    const sessionTags = new Set(input.store.versions(input.path).map((version) => version.hash));
    const tagOriginPaths = new Map<string, string[]>();
    for (const tag of sessionTags) {
      tagOriginPaths.set(tag, [input.path]);
    }
    const verdict = verifyHashlineSection({
      headerLine: rawLines[0],
      actualTag: fileHash(input.fileText),
      sessionTags,
      tagOriginPaths,
      fileLines,
    });
    if (!verdict.ok) {
      return rangeErrorMessage('stale_tag', verdict.message);
    }
    // info 段头后紧跟 `PUT N.=M:` → 范围替换计划（闭区间；空体表示删除该区间）
    const rangeHeader = rawLines[1] ?? '';
    if (rangeHeader.trim().startsWith('PUT ')) {
      let op: ReturnType<typeof parseRangePutOp>;
      try {
        op = parseRangePutOp(rangeHeader, rawLines.slice(2));
      } catch (err) {
        const kind = err instanceof EditProtocolError ? err.errorKind : 'unknown';
        return rangeErrorMessage(kind, err instanceof Error ? err.message : String(err));
      }
      if (!op) {
        return rangeErrorMessage(
          'missing_tag',
          `PUT range header is not valid for ${input.path}`,
        );
      }
      if (op.end > fileLines.length) {
        return rangeErrorMessage(
          'out_of_range',
          `Range end ${op.end} is outside ${input.path} (${fileLines.length} lines)`,
        );
      }
      const seen = input.store.head(input.path)?.seenLines ?? new Set<number>();
      for (let line = op.start; line <= op.end; line += 1) {
        if (!anchorWithinFile(line, fileLines.length)) {
          return rangeErrorMessage(
            'out_of_range',
            `anchor line ${line} is outside ${input.path} (${fileLines.length} lines)`,
          );
        }
        if (seen.size > 0 && !isAnchorSeen(seen, line)) {
          return rangeErrorMessage(
            'no_match',
            `anchor line ${line} was never shown to you for ${input.path}; read_file it again before anchoring an edit to that line`,
          );
        }
      }
      return {
        ok: true,
        rangeEdit: {
          start: op.start,
          end: op.end,
          bodyLines: op.bodyLines,
          regionText: fileLines.slice(op.start - 1, op.end).join('\n'),
        },
      };
    }
    body = stripLineAnchors(rawLines.slice(1).join('\n'));
    if (body.trim() === '') {
      return {
        ok: false,
        message: `error: edit payload carries a section header but no anchored content for ${input.path}`,
      };
    }
    // info seen-lines 溯源：载荷行锚须落在文件内且已由 read_file 展示过
    // info 必须在剥离行锚前扫描原始载荷，否则锚点信息已被丢弃
    const anchoredBody = rawLines.slice(1).join('\n');
    const seen = input.store.head(input.path)?.seenLines ?? new Set<number>();
    for (const anchor of seenLinesFromBody(canonicalizeLinePrefixes(anchoredBody))) {
      if (!anchorWithinFile(anchor, fileLines.length)) {
        return {
          ok: false,
          message: `error: anchor line ${anchor} is outside ${input.path} (${fileLines.length} lines)`,
        };
      }
      if (seen.size > 0 && !isAnchorSeen(seen, anchor)) {
        return {
          ok: false,
          message: `error: anchor line ${anchor} was never shown to you for ${input.path}; read_file it again before anchoring an edit to that line`,
        };
      }
    }
  }
  // info 裸行号锚：段头载荷内的纯行号，或带装饰前缀的裸行号
  const refSource = header
    ? body.trim()
    : DECORATED_LINE_REF_RE.test(input.oldString)
      ? input.oldString.trim()
      : '';
  if (refSource !== '' && BARE_LINE_REF_RE.test(refSource)) {
    let line: number;
    try {
      line = parseLineRef(refSource);
      validateLineRef(line, fileLines.length);
    } catch (err) {
      const message = err instanceof EditProtocolError ? err.message : String(err);
      return { ok: false, message: `error: ${message}` };
    }
    const seen = input.store.head(input.path)?.seenLines ?? new Set<number>();
    if (seen.size > 0 && !isAnchorSeen(seen, line)) {
      return {
        ok: false,
        message: `error: anchor line ${line} was never shown to you for ${input.path}; read_file it again before anchoring an edit to that line`,
      };
    }
    return { ok: true, oldString: fileLines[line - 1] ?? '' };
  }
  return { ok: true, oldString: body };
}

/** 模糊匹配的载荷行数上限 */
const FUZZY_MAX_PATTERN_LINES = 200;
/** 模糊匹配的候选窗口上限（覆盖 10k 行级文件；预筛可绕过该全扫上限） */
const FUZZY_MAX_WINDOWS = 20_000;
/** 单次模糊匹配的比较次数上限（防大文件全窗口扫描的二次方开销） */
const FUZZY_MAX_COMPARISONS = 200_000;
/** 参与相似度计算的单行字符上限 */
const FUZZY_LINE_COMPARE_CHARS = 400;
/** 启用预筛的文件行数下限（小文件直接全窗口扫描更快） */
const FUZZY_PREFILTER_MIN_LINES = 300;
/** 预筛候选窗口上限（超出即认为锚点过泛，退回全窗口扫描） */
const FUZZY_PREFILTER_MAX_STARTS = 512;
/** 预筛 token 的最短长度（过短 token 命中面太广） */
const FUZZY_PREFILTER_MIN_TOKEN_CHARS = 4;
/** 参与锚点挑选的 pattern token 数上限 */
const FUZZY_PREFILTER_MAX_TOKENS = 64;

/** 阶梯层 → 策略标签（命中档位在结果话术中可见） */
export const FUZZY_STAGE_LABEL: Record<FuzzyStage, string> = {
  default: 'fuzzy-0.95',
  sequence: 'fuzzy-0.92',
  fallback: 'fuzzy-0.8',
  none: 'none',
};

/** 最接近但未达接受条件的窗口信息（结构化报错话术数据源） */
export interface FuzzyClosestInfo {
  /** 最优窗口置信度（0~1） */
  confidence: number;
  /** 窗口首行（1 起） */
  startLine: number;
}

/** 阈值阶梯模糊匹配结果 */
export type FuzzyLadderOutcome =
  | {
      kind: 'match';
      matchedOld: string;
      matchedNew: string;
      strategy: string;
      /** 命中窗口在 fileText 中的起始字符偏移 */
      start: number;
      /** 命中窗口在 fileText 中的结束字符偏移（不含其后换行） */
      end: number;
    }
  | {
      kind: 'ambiguous';
      confidence: number;
      stage: FuzzyStage;
      /** 过阈候选数量（1 = 单候选未达接受条件） */
      candidates: number;
      /** 最优候选窗口首行（1 起；无候选时 null） */
      startLine: number | null;
    }
  | { kind: 'none'; closest?: FuzzyClosestInfo };

/** 阶梯匹配的可选约束 */
export interface FuzzyLadderOptions {
  /** 排除的字符区间（replace_all 迭代时跳过已命中窗口） */
  excluded?: ReadonlyArray<{ start: number; end: number }>;
}

/** 相似度计算用行形态（去行尾 CR、去首尾空白并按字符上限截断） */
function comparableLine(line: string): string {
  const trimmed = line.replace(/\r$/, '').trim();
  return trimmed.length > FUZZY_LINE_COMPARE_CHARS
    ? trimmed.slice(0, FUZZY_LINE_COMPARE_CHARS)
    : trimmed;
}

/** 预筛 token 提取正则（标识符形态） */
const FUZZY_TOKEN_RE = /[A-Za-z_$][\w$]{3,}/g;

/** 行首偏移表（lineStarts[i] 为第 i 行起始字符偏移） */
function buildLineStarts(fileLines: readonly string[]): number[] {
  const lineStarts = new Array<number>(fileLines.length + 1);
  lineStarts[0] = 0;
  for (let i = 0; i < fileLines.length; i += 1) {
    lineStarts[i + 1] = lineStarts[i] + fileLines[i].length + 1;
  }
  return lineStarts;
}

/** 二分查找字符偏移所在行（0 基） */
function lineIndexOfOffset(lineStarts: readonly number[], offset: number): number {
  let low = 0;
  let high = lineStarts.length - 2;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lineStarts[mid] <= offset) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return Math.max(0, high);
}

/** 统计 needle 在文本中的出现次数（达到上限即提前返回，防泛 token 全量计数） */
function countOccurrences(text: string, needle: string): number {
  let count = 0;
  let at = text.indexOf(needle);
  while (at >= 0) {
    count += 1;
    if (count > FUZZY_PREFILTER_MAX_STARTS) {
      return count;
    }
    at = text.indexOf(needle, at + needle.length);
  }
  return count;
}

/** 从 pattern 各行提取去重 token（附带所在 pattern 行号） */
function collectPatternTokens(
  patternLines: readonly string[],
): Array<{ token: string; patternLine: number }> {
  const seen = new Set<string>();
  const tokens: Array<{ token: string; patternLine: number }> = [];
  for (let line = 0; line < patternLines.length; line += 1) {
    for (const match of patternLines[line].matchAll(FUZZY_TOKEN_RE)) {
      const token = match[0];
      if (token.length < FUZZY_PREFILTER_MIN_TOKEN_CHARS || seen.has(token)) {
        continue;
      }
      seen.add(token);
      tokens.push({ token, patternLine: line });
      if (tokens.length >= FUZZY_PREFILTER_MAX_TOKENS) {
        return tokens;
      }
    }
  }
  return tokens;
}

/**
 * 模糊匹配预筛：以 pattern 中最稀有的唯一 token（或首行短语）为锚点，
 * 只返回锚点命中推算出的候选窗口起点，避免 10k 行文件逐窗口全量相似度计算。
 * 返回 null 表示不适合预筛（文件小/无锚点/锚点过泛），调用方应全窗口扫描；
 * 返回空数组表示锚点在文件中不存在，调用方也应回退全窗口扫描以保召回。
 * @param fileText 文件全文
 * @param oldString 模糊匹配载荷
 * @returns 候选窗口起点（0 基行号）或 null
 */
export function fuzzyPrefilterStarts(fileText: string, oldString: string): number[] | null {
  const patternLines = oldString.replace(/\r\n/g, '\n').split('\n');
  const fileLines = fileText.split('\n');
  if (
    fileLines.length < FUZZY_PREFILTER_MIN_LINES ||
    patternLines.length === 0 ||
    patternLines.length > FUZZY_MAX_PATTERN_LINES
  ) {
    return null;
  }
  const windows = fileLines.length - patternLines.length + 1;
  if (windows <= 0) {
    return null;
  }
  const lineStarts = buildLineStarts(fileLines);
  // info 锚点候选：稀有 token + 首个非空行短语，按出现次数升序择优
  const candidates: Array<{ needle: string; patternLine: number; count: number }> = [];
  for (const token of collectPatternTokens(patternLines)) {
    const count = countOccurrences(fileText, token.token);
    if (count > 0 && count <= FUZZY_PREFILTER_MAX_STARTS) {
      candidates.push({ needle: token.token, patternLine: token.patternLine, count });
    }
  }
  const firstLine = patternLines.find((line) => line.trim().length >= FUZZY_PREFILTER_MIN_TOKEN_CHARS);
  if (firstLine !== undefined) {
    const phrase = firstLine.trim();
    const patternLine = patternLines.indexOf(firstLine);
    const count = countOccurrences(fileText, phrase);
    if (count > 0 && count <= FUZZY_PREFILTER_MAX_STARTS) {
      candidates.push({ needle: phrase, patternLine, count });
    }
  }
  if (candidates.length === 0) {
    return null;
  }
  candidates.sort((left, right) => left.count - right.count);
  const anchor = candidates[0];
  const starts = new Set<number>();
  let at = fileText.indexOf(anchor.needle);
  while (at >= 0) {
    const start = lineIndexOfOffset(lineStarts, at) - anchor.patternLine;
    if (start >= 0 && start < windows) {
      starts.add(start);
      if (starts.size >= FUZZY_PREFILTER_MAX_STARTS) {
        return null;
      }
    }
    at = fileText.indexOf(anchor.needle, at + anchor.needle.length);
  }
  return [...starts].sort((left, right) => left - right);
}

/**
 * 精确与容差层全部落空后的阈值阶梯模糊匹配：
 * 逐行相似度取均值作为窗口置信度，再按 0.95 / 0.92 / 0.8 三档与主导性判定命中；
 * 多个近似窗口互不压倒时判为歧义，交由调用方提示补充上下文。
 * 支持字符区间排除（replace_all 迭代）与 closest 信息追踪（结构化报错）。
 */
export function resolveFuzzyLadderMatch(
  fileText: string,
  oldString: string,
  newString: string,
  options?: FuzzyLadderOptions,
): FuzzyLadderOutcome {
  const oldLines = oldString.replace(/\r\n/g, '\n').split('\n');
  const fileLines = fileText.split('\n');
  if (oldLines.length === 0 || oldLines.length > FUZZY_MAX_PATTERN_LINES) {
    return { kind: 'none' };
  }
  const windows = fileLines.length - oldLines.length + 1;
  if (windows <= 0) {
    return { kind: 'none' };
  }
  // info 全扫预算：仅在预筛不可用时作为硬门槛；预筛可绕过窗口数上限只评估候选
  const withinFullScanBudget =
    windows <= FUZZY_MAX_WINDOWS && windows * oldLines.length <= FUZZY_MAX_COMPARISONS;
  const lineStarts = buildLineStarts(fileLines);
  const excluded = options?.excluded ?? [];
  const pattern = oldLines.map(comparableLine);
  const candidates: FuzzyCandidate[] = [];
  // info closest 追踪：已评估窗口（含未过 0.8 门槛的）最优置信度，供报错话术取首差异对
  let closest: FuzzyClosestInfo | undefined;
  // info 单窗口评估：相似度均值 → closest 追踪 → 过阈值入候选
  const visitWindow = (start: number): void => {
    const windowStart = lineStarts[start];
    const windowEnd = lineStarts[start + oldLines.length] - 1;
    // info 区间排除：与任一已命中区间重叠的窗口整体跳过（不参与候选与 closest）
    if (excluded.some((range) => windowStart < range.end && windowEnd > range.start)) {
      return;
    }
    let sum = 0;
    for (let offset = 0; offset < oldLines.length; offset += 1) {
      sum += similarity(pattern[offset], comparableLine(fileLines[start + offset] ?? ''));
    }
    const confidence = sum / oldLines.length;
    if (!closest || confidence > closest.confidence) {
      closest = { confidence, startLine: start + 1 };
    }
    if (confidence >= FALLBACK_THRESHOLD) {
      candidates.push({ index: start, confidence });
    }
  };
  // info 首行/唯一 token 预筛：大文件只评估锚点命中的候选窗口
  const prefiltered = fuzzyPrefilterStarts(fileText, oldString);
  if (prefiltered === null) {
    if (!withinFullScanBudget) {
      return { kind: 'none' };
    }
    for (let start = 0; start < windows; start += 1) {
      visitWindow(start);
    }
  } else {
    for (const start of prefiltered) {
      visitWindow(start);
    }
    // info 预筛零候选：在预算内回退全窗口扫描以保召回；超预算时保持有界不盲扫
    if (candidates.length === 0 && withinFullScanBudget) {
      closest = undefined;
      for (let start = 0; start < windows; start += 1) {
        visitWindow(start);
      }
    }
  }
  const selection = selectFuzzyCandidate(candidates);
  if (selection.index === null) {
    return closest !== undefined ? { kind: 'none', closest } : { kind: 'none' };
  }
  // info 接受条件：主导命中（≥0.97 且与次优差距 ≥0.08），或唯一候选且达到 0.92 档
  const strong =
    selection.dominant ||
    (candidates.length === 1 && selection.confidence >= SEQUENCE_FUZZY_THRESHOLD);
  if (!strong) {
    return {
      kind: 'ambiguous',
      confidence: selection.confidence,
      stage: selection.stage,
      candidates: candidates.length,
      startLine: selection.index + 1,
    };
  }
  const startIdx = selection.index;
  const fileHasCrlf = fileText.includes('\r\n');
  const matchedOld = fileLines.slice(startIdx, startIdx + oldLines.length).join('\n');
  const matchedNew = newString
    .replace(/\r\n/g, '\n')
    .split('\n')
    .join(fileHasCrlf ? '\r\n' : '\n');
  return {
    kind: 'match',
    matchedOld,
    matchedNew,
    strategy: FUZZY_STAGE_LABEL[selection.stage],
    start: lineStarts[startIdx],
    end: lineStarts[startIdx + oldLines.length] - 1,
  };
}
