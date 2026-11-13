/**
 * workspaceToolsCore — IDE agent 工作区读/搜工具纯核心（洋葱圈 Core 层）
 * 提供 agent 工具规格（Read/Glob/Grep），纯函数无 IO：
 * 文件枚举/读取由 Service 层完成后喂入（与 collectFiles/忽略目录语义解耦）。
 */

import { makeRe as minimatchMakeRe } from 'minimatch';
import path from 'path';

import { normalizeMsysDrivePath } from './msysPathCore';

/** 读取分页默认/上限（行） */
export const READ_DEFAULT_LIMIT = 2000;

/**
 * read_file 输出字符硬上限（50KB，全工具统一输出口径）：
 * 行数上限拦不住超长单行内容（minified JSON/lock 文件/压缩产物），
 * 字符闸保证单次读取结果不撑爆下一步请求体
 */
export const READ_OUTPUT_MAX_CHARS = 50_000;

/** read_file 单行显示列宽预算（超宽行以 `…` 截断并附列宽标记） */
export const READ_MAX_LINE_CHARS = 512;

/** glob 匹配返回上限 */
export const GLOB_MAX_RESULTS = 100;

/** glob 每根 stat 窗口（截断先行：仅窗口内做 mtime 排序，stat 数不随全量命中增长） */
export const GLOB_STAT_WINDOW = GLOB_MAX_RESULTS * 4;

/** grep 返回上限（命中条数） */
export const GREP_MAX_HITS = 200;

/** grep 扫描硬护栏（head_limit=0 不限量时的防御性上限；全量收集语义的可控版） */
export const GREP_SCAN_HARD_GUARD = 5000;

/** grep 结果输出预算（字符；超限截断附明示） */
export const GREP_OUTPUT_MAX_CHARS = 20_000;

/** grep 单行截断阈值 */
export const GREP_MAX_LINE_CHARS = 500;

/**
 * 判定绝对路径是否位于根目录内部（含等于根目录；）
 * 使用 path.relative 而非 startsWith 前缀比较：规避 Windows 盘符/大小写漂移误报
 * 与 sibling 前缀误报（如 root=abc 时 abcd 被误判内部）
 */
export function isPathInsideRoot(rootAbs: string, abs: string): boolean {
  // info Windows 文件系统大小写不敏感：比较统一降小写（仅用于判定，不影响返回值）
  const norm = (p: string): string => {
    // info 先归一 MSYS 盘符别名（/c/x → C:/x），再做 resolve，避免落到当前盘符
    const resolved = path.resolve(normalizeMsysDrivePath(p) ?? p);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  const rel = path.relative(norm(rootAbs), norm(abs));
  // info rel 为空 = 等于根；非 ../ 开头且非绝对 = 内部（跨盘符时 relative 返回绝对路径，isAbsolute 兜住）
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * 只读路径白名单判定：工作区根内或任一额外可读根（readableRoots）内均放行
 * （skill/command 激活轮允许读取其资源目录；
 * 写类工具不适用——写入仍限定工作区根内）
 */
export function isPathAllowedRead(
  abs: string,
  workspaceRoot: string,
  extraReadableRoots?: string[],
): boolean {
  if (workspaceRoot && isPathInsideRoot(workspaceRoot, abs)) {
    return true;
  }
  for (const root of extraReadableRoots ?? []) {
    if (root && isPathInsideRoot(root, abs)) {
      return true;
    }
  }
  return false;
}

/** 单文件内容读取上限（字节） */
export const READ_MAX_BYTES = 2 * 1024 * 1024;

/** 二进制/媒体扩展名（读取拒绝并提示） */
export const BINARY_FILE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.pdf', '.zip', '.gz', '.tar',
  '.rar', '.7z', '.exe', '.dll', '.so', '.dylib', '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.mp3', '.mp4', '.mov', '.wav', '.avi', '.mkv', '.wasm', '.node', '.bin', '.dat',
]);

/** 判定读取目标是否按二进制拒绝处理 */
export function isBinaryFileExtension(relPath: string): boolean {
  const idx = relPath.lastIndexOf('.');
  if (idx < 0) {
    return false;
  }
  return BINARY_FILE_EXTENSIONS.has(relPath.slice(idx).toLowerCase());
}

/** 读取分页裁剪（1 起行号；返回带行号前缀的正文与是否截断/越界） */
export function renderReadFileWithLineNumbers(
  content: string,
  offset: number,
  limit: number,
): {
  text: string;
  truncated: boolean;
  totalLines: number;
  pastEnd: boolean;
  /** 字符闸截断（行数上限对超长单行内容无效时的兜底标记） */
  charsTruncated: boolean;
  /** 完整展示的末行号（字符闸截断发生在行中时为截断点前一行；正常分页时为窗口末行） */
  lastCompleteLine: number;
  /** 是否存在按列宽预算截断的显示行（投影尾部会附列宽标记） */
  columnTruncated: boolean;
  /** 首个被列宽截断的行号（1 起；无截断时缺省） */
  columnFirstLine?: number;
  /** 末个被列宽截断的行号（1 起；无截断时缺省） */
  columnLastLine?: number;
} {
  const lines = content.split(/\r?\n/);
  const start = Math.max(0, Math.floor(offset) - 1);
  const safeLimit = Math.min(Math.max(1, Math.floor(limit) || READ_DEFAULT_LIMIT), READ_DEFAULT_LIMIT);
  const slice = lines.slice(start, start + safeLimit);
  let text = slice.map((line, i) => `${String(start + i + 1).padStart(6, ' ')}|${line}`).join('\n');
  // info 字符硬上限：超长单行内容按字符截断（行数截断标记之外独立标记）
  let charsTruncated = false;
  if (text.length > READ_OUTPUT_MAX_CHARS) {
    text = text.slice(0, READ_OUTPUT_MAX_CHARS);
    charsTruncated = true;
  }
  // info 字符闸截断发生在某行中间时该行不完整：定位截断点前最后一个完整的行前缀。
  // info 该行不可登记为「模型已见」（seen-lines 溯源据此拒绝以半截行内容锚定的编辑）。
  let lastCompleteLine = start + slice.length;
  if (charsTruncated) {
    const cutText = text.slice(0, READ_OUTPUT_MAX_CHARS);
    lastCompleteLine = start;
    let cursor = 0;
    for (let i = 0; i < slice.length; i += 1) {
      const rendered = `${String(start + i + 1).padStart(6, ' ')}|${slice[i]}`;
      if (cursor + rendered.length > cutText.length) {
        break;
      }
      cursor += rendered.length + 1;
      lastCompleteLine = start + i + 1;
    }
  }
  // info 列宽预算：超宽显示行按列宽截断并记录行号区间；
  // info 投影尾部追加明确标记，写回守卫据此拒绝把截断回显当全文回写
  const column = truncateReadColumns(text);
  return {
    text: column.text,
    truncated: start + slice.length < lines.length,
    totalLines: lines.length,
    // info 起始行超过文件总行数（非空文件）视为越界
    pastEnd: lines.length > 0 && start >= lines.length,
    charsTruncated,
    lastCompleteLine,
    columnTruncated: column.truncated,
    ...(column.firstLine !== undefined ? { columnFirstLine: column.firstLine } : {}),
    ...(column.lastLine !== undefined ? { columnLastLine: column.lastLine } : {}),
  };
}

/** 列宽截断结果（末行号 + 是否截断） */
interface ReadColumnTruncation {
  text: string;
  truncated: boolean;
  firstLine?: number;
  lastLine?: number;
}

/**
 * 按显示列宽预算截断超宽行并追加列宽标记。
 * 标记与读工具输出同形（`[Some lines truncated to N chars]`），写回守卫可识别。
 */
function truncateReadColumns(text: string): ReadColumnTruncation {
  const rows = text.split('\n');
  let firstLine: number | undefined;
  let lastLine: number | undefined;
  const capped = rows.map((row) => {
    if (row.length <= READ_MAX_LINE_CHARS) {
      return row;
    }
    const lineNumber = Number(/^\s*(\d+)\|/.exec(row)?.[1] ?? '');
    if (Number.isFinite(lineNumber)) {
      firstLine = firstLine === undefined ? lineNumber : Math.min(firstLine, lineNumber);
      lastLine = lastLine === undefined ? lineNumber : Math.max(lastLine, lineNumber);
    }
    return `${row.slice(0, READ_MAX_LINE_CHARS - 1)}…`;
  });
  if (firstLine === undefined) {
    return { text, truncated: false };
  }
  return {
    text: `${capped.join('\n')}\n[Some lines truncated to ${READ_MAX_LINE_CHARS} chars]`,
    truncated: true,
    firstLine,
    lastLine,
  };
}

/** glob 匹配选项（大小写不敏感用于 Windows 路径语义） */
export interface GlobMatchOptions {
  /** 大小写不敏感（Windows 文件系统语义） */
  caseInsensitive?: boolean;
}

/** pattern → RegExp 编译缓存（minimatch.makeRe 每次编译有开销；上限 256 防膨胀） */
const globReCache = new Map<string, RegExp | null>();

/** 取缓存编译后的 glob 正则（dot:true 支持点文件语义；nocase 用于 Windows 路径大小写） */
function getCachedGlobRegExp(pattern: string, nocase: boolean): RegExp | null {
  const key = `${nocase ? 'i' : 's'}|${pattern}`;
  const hit = globReCache.get(key);
  if (hit !== undefined) {
    return hit;
  }
  let re: RegExp | null = null;
  try {
    // info minimatch v3 makeRe 失败返回 false（类型为 RegExp | false）
    const compiled = minimatchMakeRe(pattern, { dot: true, nocase, nonegate: true });
    re = compiled === false ? null : compiled;
  } catch {
    re = null;
  }
  if (globReCache.size >= 256) {
    globReCache.clear();
  }
  globReCache.set(key, re);
  return re;
}

/**
 * globstar 零层变体展开（采用 minimatch v5+ 行为）：
 * v3 的「a + globstar + b」不匹配零层目录的 a/b——补中间段折叠变体递归展开
 */
function expandGlobstarVariants(pattern: string, depth = 0): string[] {
  if (depth >= 4 || !pattern.includes('/**/')) {
    return [pattern];
  }
  const collapsed = pattern.replace('/**/', '/');
  return [pattern, ...expandGlobstarVariants(collapsed, depth + 1)];
}

/**
 * glob 匹配（minimatch 内核：完整 ** / * / ? / {a,b} / [abc] / extglob 语义；
 * 替换自研正则以消除 extglob 静默不匹配等行为分叉）
 * @param relPath 工作区相对路径（/ 分隔）
 * @param pattern glob 模式（/ 分隔）
 * @param opts 匹配选项（caseInsensitive 用于 Windows 路径语义）
 */
export function matchGlobPattern(
  relPath: string,
  pattern: string,
  opts?: GlobMatchOptions,
): boolean {
  for (const variant of expandGlobstarVariants(pattern)) {
    const re = getCachedGlobRegExp(variant, opts?.caseInsensitive === true);
    if (re?.test(relPath)) {
      return true;
    }
  }
  return false;
}

/** glob 过滤结果（排序截断后的命中列表 + 全量命中数） */
export interface GlobFilterResult {
  /** 命中列表（字典序、大小写不敏感排序，截取至上限） */
  hits: string[];
  /** 全量命中数（截断提示用） */
  totalMatches: number;
}

/**
 * glob 过滤（纯函数：候选路径列表 → 排序命中列表 + 全量命中数，超上限截断）
 * @param candidates 工作区相对路径候选
 * @param pattern glob 模式
 * @param opts 上限（默认 100）与大小写选项
 */
export function filterGlobMatches(
  candidates: string[],
  pattern: string,
  opts?: { limit?: number } & GlobMatchOptions,
): GlobFilterResult {
  const limit = opts?.limit ?? GLOB_MAX_RESULTS;
  const hits = filterGlobMatchesAll(candidates, pattern, {
    caseInsensitive: opts?.caseInsensitive,
  });
  return {
    hits: hits.slice(0, limit),
    totalMatches: hits.length,
  };
}

/**
 * glob 全量命中（字典序，不截断）：
 * 供需要在截断前做 mtime 重排的调用方使用（先排序后截断，最近改动文件不因字典序丢出窗口）
 */
export function filterGlobMatchesAll(
  candidates: string[],
  pattern: string,
  matchOpts?: GlobMatchOptions,
): string[] {
  const effectiveOpts = matchOpts?.caseInsensitive
    ? { caseInsensitive: true }
    : undefined;
  const hits = candidates.filter((rel) => matchGlobPattern(rel, pattern, effectiveOpts));
  hits.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return hits;
}

/** glob 每根预截断窗口结果 */
export interface GlobWindowResult {
  /** 每根窗口内条目（字典序前 window 条；根序与传入一致） */
  windows: string[][];
  /** 全量命中总数（截断前；供输出头「Found N ...」展示） */
  totalMatches: number;
  /** 是否存在命中超窗的根（真 = 输出需附截断先行提示） */
  windowApplied: boolean;
}

/**
 * glob 每根预截断窗口（截断先行）：
 * mtime 排序依赖逐文件 stat，成本随待排序命中数线性增长（大仓库全量 stat 形成秒级长队）；
 * 每根仅保留字典序前 window 条进入 stat/排序阶段，stat 数封顶；
 * 全量命中数按截断前统计（输出头的信息量不受影响）
 * @param perRootMatches 每根全量命中（根内已字典序）
 * @param window 每根窗口大小（默认 GLOB_STAT_WINDOW）
 */
export function windowGlobMatchesPerRoot(
  perRootMatches: string[][],
  window: number = GLOB_STAT_WINDOW,
): GlobWindowResult {
  let totalMatches = 0;
  let windowApplied = false;
  const windows = perRootMatches.map((matches) => {
    totalMatches += matches.length;
    if (matches.length <= window) {
      return matches;
    }
    windowApplied = true;
    return matches.slice(0, window);
  });
  return { windows, totalMatches, windowApplied };
}

/**
 * glob 截断先行提示（命中超窗时附于输出尾部）：
 * 明示热度排序仅覆盖窗口内条目，提示收窄 pattern/子目录以获取完整排序
 * @param window 每根窗口大小
 * @param totalMatches 全量命中总数
 */
export function globWindowNotice(window: number, totalMatches: number): string {
  return (
    `Note: ${totalMatches} files matched; roots with more than ${window} matches were ranked within the first ${window} — ` +
    'narrow the pattern or scope to a subdirectory for exact recency ordering.'
  );
}

/** grep 墙钟超时（毫秒）：JS 全库扫描的时间上限，超时返回部分结果并附收窄指引 */
export const GREP_WALL_CLOCK_TIMEOUT_MS = 30_000;

/**
 * 路径按 mtime 降序排序（K4：最近改动优先）：
 * mtime 未知（null，stat 失败）保持相对原序排到尾部；同 mtime 保持字典序稳定。
 * @param entries 相对路径 + stat 到的 mtime（毫秒；null = 未知）
 * @returns 排序后的相对路径列表
 */
export function sortPathsByMtimeDesc(
  entries: Array<{ rel: string; mtimeMs: number | null }>,
): string[] {
  return entries
    .map((e, idx) => ({ ...e, idx }))
    .sort((a, b) => {
      const aTime = a.mtimeMs ?? Number.NEGATIVE_INFINITY;
      const bTime = b.mtimeMs ?? Number.NEGATIVE_INFINITY;
      if (aTime !== bTime) {
        return bTime - aTime;
      }
      // info 同 mtime（含双 null）：保持字典序稳定
      return a.rel.localeCompare(b.rel, undefined, { sensitivity: 'base' }) || a.idx - b.idx;
    })
    .map((e) => e.rel);
}

/** grep 无命中输出（K7：附放宽指引，防模型反复重试同一查询） */
export const GREP_NO_MATCHES_NOTE =
  'No matches. Check spelling or broaden the pattern / path filters.';

/** 单条 grep 输出行 */
export type GrepHit = {
  /** 工作区相对路径 */
  path: string;
  /** 行号（1 起；files_with_matches 占位为 0） */
  line: number;
  /** 行文本（截断至 GREP_MAX_LINE_CHARS 字符） */
  text: string;
  /** 是否命中行（false = 上下文行） */
  isMatch: boolean;
};

/** grep 输出模式（与 ripgrep 一致） */
export type GrepOutputMode = 'content' | 'files_with_matches' | 'count';

/** grep 输入选项 */
export type GrepOptions = {
  /** 大小写不敏感（-i） */
  caseInsensitive?: boolean;
  /** 输出模式（默认 content） */
  outputMode?: GrepOutputMode;
  /** 命中行前上下文行数（-B） */
  contextBefore?: number;
  /** 命中行后上下文行数（-A） */
  contextAfter?: number;
  /** 是否显示行号前缀（-n，content 模式默认 true） */
  showLineNumbers?: boolean;
};

/** 常见语言 type 键 → 扩展名组（ripgrep type 精简映射） */
export const GREP_TYPE_EXTENSIONS: Record<string, readonly string[]> = {
  ts: ['.ts', '.tsx'],
  js: ['.js', '.jsx', '.mjs', '.cjs'],
  tsx: ['.tsx'],
  jsx: ['.jsx'],
  json: ['.json'],
  py: ['.py'],
  python: ['.py'],
  rust: ['.rs'],
  go: ['.go'],
  java: ['.java'],
  c: ['.c', '.h'],
  cpp: ['.cpp', '.cc', '.cxx', '.hpp', '.hh'],
  csharp: ['.cs'],
  rb: ['.rb'],
  ruby: ['.rb'],
  php: ['.php'],
  swift: ['.swift'],
  kt: ['.kt'],
  md: ['.md', '.markdown'],
  yaml: ['.yml', '.yaml'],
  yml: ['.yml', '.yaml'],
  html: ['.html', '.htm'],
  css: ['.css', '.scss', '.less'],
  sh: ['.sh', '.bash'],
  sql: ['.sql'],
  xml: ['.xml'],
  vue: ['.vue'],
};

/** 单行 grep 判定（编译一次正则，非法模式返回 null；multiline 时启用 dotAll 跨行匹配） */
export function compileGrepRegExp(
  pattern: string,
  caseInsensitive: boolean,
  multiline?: boolean,
): RegExp | null {
  try {
    return new RegExp(pattern, `${caseInsensitive ? 'i' : ''}${multiline ? 'gs' : ''}`);
  } catch {
    return null;
  }
}

/**
 * 文件内容 grep 扫描（纯函数：内容 → 输出行列表；不做 IO）
 * - files_with_matches：命中返回单条占位（path）
 * - count：每文件输出一条「path → 命中数」（text 存数字字符串）
 * - content：命中行 + 可选上下文行（isMatch 标记区分；多段命中间由格式化层补 -- 分隔）
 * - multiline：整文 dotAll 匹配（命中片段起行输出）
 */
export function grepFileContent(
  relPath: string,
  content: string,
  re: RegExp,
  options: GrepOptions = {},
): GrepHit[] {
  const mode = options.outputMode ?? 'content';
  if (mode === 'files_with_matches') {
    return re.test(content) ? [{ path: relPath, line: 0, text: '', isMatch: true }] : [];
  }
  const lines = content.split(/\r?\n/);
  if (mode === 'count') {
    let count = 0;
    for (const line of lines) {
      if (re.test(line)) count += 1;
    }
    return count > 0 ? [{ path: relPath, line: count, text: String(count), isMatch: true }] : [];
  }
  // info multiline：整文匹配（命中片段按起始行输出）
  if (re.flags.includes('s')) {
    const hits: GrepHit[] = [];
    re.lastIndex = 0;
    let m = re.exec(content);
    while (m) {
      const startLine = content.slice(0, m.index).split(/\r?\n/).length;
      hits.push({
        path: relPath,
        line: startLine,
        text:
          (m[0].length > GREP_MAX_LINE_CHARS
            ? `${m[0].slice(0, GREP_MAX_LINE_CHARS)}…`
            : m[0]
          ).replace(/\r?\n/g, '\\n'),
        isMatch: true,
      });
      if (m[0].length === 0) {
        re.lastIndex += 1;
      }
      m = re.exec(content);
    }
    return hits;
  }
  const before = Math.max(0, options.contextBefore ?? 0);
  const after = Math.max(0, options.contextAfter ?? 0);
  const showLineNumbers = options.showLineNumbers ?? true;
  // info 收集命中行号 → 展开上下文窗口（命中优先标记）
  const outputRows = new Map<number, { line: string; isMatch: boolean }>();
  for (let i = 0; i < lines.length; i += 1) {
    if (!re.test(lines[i])) {
      continue;
    }
    for (
      let j = Math.max(0, i - before);
      j <= Math.min(lines.length - 1, i + after);
      j += 1
    ) {
      const existing = outputRows.get(j);
      outputRows.set(j, {
        line: lines[j],
        isMatch: existing?.isMatch || j === i,
      });
    }
  }
  const sortedRows = [...outputRows.entries()].sort((a, b) => a[0] - b[0]);
  return sortedRows.map(([idx, row]) => ({
    path: relPath,
    line: showLineNumbers ? idx + 1 : 0,
    text:
      row.line.length > GREP_MAX_LINE_CHARS
        ? `${row.line.slice(0, GREP_MAX_LINE_CHARS)}…`
        : row.line,
    isMatch: row.isMatch,
  }));
}

/**
 * grep 输出格式化（ripgrep 风格 path:line: text；上下文行用 path-line- text；同文件不连续窗口间 -- 分隔）
 */
export function formatGrepHits(hits: GrepHit[]): string {
  if (hits.length === 0) {
    return GREP_NO_MATCHES_NOTE;
  }
  const lines: string[] = [];
  let prevPath: string | null = null;
  let prevLine = -1;
  for (const h of hits) {
    // info files_with_matches 占位行：仅输出路径
    if (h.line === 0 && h.text === '') {
      lines.push(h.path);
      prevPath = h.path;
      prevLine = -1;
      continue;
    }
    // info 同文件内不连续窗口之间补 -- 分隔（ripgrep 语义；跨文件不重复分隔）
    if (h.path === prevPath && prevLine >= 0 && h.line > prevLine + 1) {
      lines.push('--');
    }
    const sep = h.isMatch ? ':' : '-';
    const lineNo = h.line > 0 ? `${h.line}` : '';
    lines.push(lineNo ? `${h.path}${sep}${lineNo}${sep} ${h.text}` : `${h.path}${sep} ${h.text}`);
    prevPath = h.path;
    prevLine = h.line;
  }
  return lines.join('\n');
}

/** 精确编辑匹配命中策略 */
export type EditMatchStrategy =
  | 'exact'
  | 'crlf'
  | 'lf-normalized'
  | 'trailing-trimmed';

/** 精确编辑匹配结果（归一化后的实际匹配串与替换串） */
export type EditMatchResult = {
  /** 实际命中的文件内文本（用于唯一性计数与替换源） */
  matchedOld: string;
  /** 与 matchedOld 行尾风格一致的替换文本 */
  matchedNew: string;
  /** 命中策略 */
  strategy: EditMatchStrategy;
};

/** 行尾空白剥离（层四容差匹配用；含 \r——CRLF 文件 split('\n') 后行尾残留 \r，不剥会导致 trim 容差失效） */
function stripTrailingWhitespace(line: string): string {
  return line.replace(/[ \t\r]+$/, '');
}

/**
 * 精确编辑匹配解析（四层降级，Edit 工具容差语义）：
 * 1. exact：原文精确匹配
 * 2. crlf：文件 CRLF 且 old 仅 LF → old/new 的 \n 升级 \r\n 后匹配
 * 3. lf-normalized：old 含 \r\n 且文件纯 LF → 归一化后匹配
 * 4. trailing-trimmed：逐行剥离行尾空白后窗口匹配（行尾空白容差）
 * @returns null = 全部策略未命中
 */
export function resolveEditMatch(
  fileText: string,
  oldString: string,
  newString: string,
): EditMatchResult | null {
  // info 层一：原文精确匹配
  if (fileText.includes(oldString)) {
    return { matchedOld: oldString, matchedNew: newString, strategy: 'exact' };
  }
  // info 层二：CRLF 适配（两步归一：old/new 先统一归一 LF，再整体升级为文件行尾风格），
  // info 混合行尾 old_string（\r\n 与 \n 混杂）也能命中
  const fileHasCrlf = fileText.includes('\r\n');
  if (fileHasCrlf) {
    const crlfOld = oldString.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
    const crlfNew = newString.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
    if (fileText.includes(crlfOld)) {
      return { matchedOld: crlfOld, matchedNew: crlfNew, strategy: 'crlf' };
    }
  }
  // info 层三：LF 归一化（old 按 CRLF 提供，文件为 LF）
  if (oldString.includes('\r\n')) {
    const lfOld = oldString.replace(/\r\n/g, '\n');
    const lfNew = newString.replace(/\r\n/g, '\n');
    if (fileText.includes(lfOld)) {
      return { matchedOld: lfOld, matchedNew: lfNew, strategy: 'lf-normalized' };
    }
  }
  // info 层四：行尾空白容差（逐行 rstrip 后窗口匹配；：stripped 匹配必须唯一，
  // info 多个 trim 等价窗口时放弃回退显式报 not found，防止静默替换第一个窗口 / replace_all 漏替换）
  const fileLines = fileText.split('\n');
  const oldLines = oldString.replace(/\r\n/g, '\n').split('\n');
  if (oldLines.length > 0 && oldLines.length <= fileLines.length) {
    const oldTrimmed = oldLines.map(stripTrailingWhitespace);
    const matchedWindows: string[] = [];
    for (let start = 0; start <= fileLines.length - oldLines.length; start += 1) {
      let ok = true;
      for (let i = 0; i < oldLines.length; i += 1) {
        if (stripTrailingWhitespace(fileLines[start + i]) !== oldTrimmed[i]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        // info 命中窗口：保留文件原始行尾风格的窗口原文
        matchedWindows.push(fileLines.slice(start, start + oldLines.length).join('\n'));
      }
    }
    // info 唯一性判定：各窗口原文一致（完全相同）视为唯一命中；不同原文的多窗口属歧义
    const distinct = [...new Set(matchedWindows)];
    if (distinct.length === 1) {
      const newLines = newString.replace(/\r\n/g, '\n').split('\n');
      const matchedNew = newLines.join(fileHasCrlf ? '\r\n' : '\n');
      return { matchedOld: distinct[0], matchedNew, strategy: 'trailing-trimmed' };
    }
    if (distinct.length > 1) {
      return null;
    }
  }
  return null;
}

/** glob 枚举墙钟预算（毫秒；超时明确提示不完整而非挂起整个回合） */
export const GLOB_TIMEOUT_MS = 5000;

/** glob 枚举超时错误（携带预算与实际耗时，供提示文案使用） */
export class GlobEnumerationTimeoutError extends Error {
  /** 预算毫秒数 */
  readonly timeoutMs: number;
  /** 实际耗时毫秒数 */
  readonly elapsedMs: number;

  /** 构造超时错误（message 说明预算与耗时） */
  constructor(timeoutMs: number, elapsedMs: number) {
    super(`glob enumeration timed out after ${timeoutMs}ms (elapsed ${elapsedMs}ms)`);
    this.name = 'GlobEnumerationTimeoutError';
    this.timeoutMs = timeoutMs;
    this.elapsedMs = elapsedMs;
  }
}

/** 构造 glob 超时提示：明示结果不完整，绝不暗示"文件不存在" */
export function globTimeoutNotice(timeoutMs: number, elapsedMs: number): string {
  return (
    `Glob enumeration timed out after ${timeoutMs}ms (elapsed ${elapsedMs}ms); ` +
    'results are INCOMPLETE, NOT proof that files do not exist. ' +
    'Narrow the pattern/path and retry, or use list_dir on the expected directory.'
  );
}

/** 竞速 glob 枚举：预算内完成返回结果；超时抛 GlobEnumerationTimeoutError（预算可注入便于测试） */
export async function raceGlobEnumeration(
  enumerate: () => Promise<string[][]>,
  options: { timeoutMs?: number } = {},
): Promise<string[][]> {
  const timeoutMs = options.timeoutMs ?? GLOB_TIMEOUT_MS;
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new GlobEnumerationTimeoutError(timeoutMs, Date.now() - startedAt));
    }, timeoutMs);
  });
  try {
    const enumeration = enumerate();
    // info 超时弃用后抑制落选枚举的迟到拒绝，避免未处理 rejection
    enumeration.catch(() => undefined);
    return await Promise.race([enumeration, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
