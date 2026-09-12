/**
 * workspaceToolsCore — IDE agent 工作区读/搜工具纯核心（洋葱圈 Core 层）
 * 提供 agent 工具规格（Read/Glob/Grep），纯函数无 IO：
 * 文件枚举/读取由 Service 层完成后喂入（与 collectFiles/忽略目录语义解耦）。
 */

/** 读取分页默认/上限（行） */
export const READ_DEFAULT_LIMIT = 2000;

/** glob 匹配返回上限 */
export const GLOB_MAX_RESULTS = 100;

/** grep 返回上限（命中条数） */
export const GREP_MAX_HITS = 200;

/** 单文件内容读取上限（字节；对齐 Async 2MB） */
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
): { text: string; truncated: boolean; totalLines: number; pastEnd: boolean } {
  const lines = content.split(/\r?\n/);
  const start = Math.max(0, Math.floor(offset) - 1);
  const safeLimit = Math.min(Math.max(1, Math.floor(limit) || READ_DEFAULT_LIMIT), READ_DEFAULT_LIMIT);
  const slice = lines.slice(start, start + safeLimit);
  const text = slice.map((line, i) => `${String(start + i + 1).padStart(6, ' ')}|${line}`).join('\n');
  return {
    text,
    truncated: start + slice.length < lines.length,
    totalLines: lines.length,
    // info 起始行超过文件总行数（非空文件）视为越界
    pastEnd: lines.length > 0 && start >= lines.length,
  };
}

/** glob 匹配选项（大小写不敏感用于 Windows 路径语义） */
export interface GlobMatchOptions {
  /** 大小写不敏感（Windows 文件系统语义） */
  caseInsensitive?: boolean;
}

/** 展开 {a,b} 花括号交替（非嵌套解析，展开数上限 64 防爆炸） */
function expandGlobBraceAlternatives(pattern: string): string[] {
  const open = pattern.indexOf('{');
  if (open < 0) {
    return [pattern];
  }
  const close = pattern.indexOf('}', open + 1);
  if (close < 0) {
    return [pattern];
  }
  const head = pattern.slice(0, open);
  const tail = pattern.slice(close + 1);
  const out: string[] = [];
  for (const alt of pattern.slice(open + 1, close).split(',')) {
    for (const expanded of expandGlobBraceAlternatives(head + alt + tail)) {
      out.push(expanded);
      if (out.length >= 64) {
        return out;
      }
    }
  }
  return out;
}

/** 单段 glob → 正则片段（* 段内任意、? 单字符、[...] 字符类、其余字面量） */
function globSegmentToRegExp(seg: string): string {
  let re = '';
  let i = 0;
  while (i < seg.length) {
    const ch = seg[i];
    if (ch === '*') {
      re += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      re += '[^/]';
      i += 1;
      continue;
    }
    if (ch === '[') {
      const close = seg.indexOf(']', i + 1);
      if (close > i + 1) {
        let body = seg.slice(i + 1, close);
        const negated = body.startsWith('!') || body.startsWith('^');
        if (negated) {
          body = `^${body.slice(1)}`;
        }
        // info 类内剔除路径分隔符与方括号（防御非法类）；空类回退字面量
        const safeBody = body.replace(/[/[\]\\]/g, '');
        if (safeBody && safeBody !== '^') {
          re += `[${safeBody}]`;
          i = close + 1;
          continue;
        }
      }
      re += '\\[';
      i += 1;
      continue;
    }
    re += /[a-zA-Z0-9_-]/.test(ch) ? ch : `\\${ch}`;
    i += 1;
  }
  return re;
}

/** 单个 glob 模式（已展开花括号）→ 完整正则（** 跨目录折叠边界斜杠；尾部 ** 匹配目录下任意文件） */
function globPatternToRegExp(pattern: string): RegExp | null {
  const segs = pattern.split('/');
  let re = '';
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (seg === '**') {
      // info '**' 吞并相邻斜杠：a/**/b 等价 a/b、a/x/b、a/x/y/b
      re += '(?:[^/]+/)*';
      // info 尾部 '**'：匹配目录下零或多层的任意文件（src/** 等价 src/**/*）
      if (i === segs.length - 1) {
        re += '[^/]+';
      }
      continue;
    }
    re += globSegmentToRegExp(seg);
    if (i < segs.length - 1) {
      re += '/';
    }
  }
  try {
    return new RegExp(`^${re}$`);
  } catch {
    return null;
  }
}

/**
 * glob 匹配（** 跨目录、* 单段、? 单字符、{a,b} 交替、[abc] 字符类）
 * @param relPath 工作区相对路径（/ 分隔）
 * @param pattern glob 模式（/ 分隔）
 * @param opts 匹配选项（caseInsensitive 用于 Windows 路径语义）
 */
export function matchGlobPattern(
  relPath: string,
  pattern: string,
  opts?: GlobMatchOptions,
): boolean {
  const candidates = expandGlobBraceAlternatives(pattern);
  for (const candidate of candidates) {
    const re = globPatternToRegExp(candidate);
    if (re?.test(relPath)) {
      return true;
    }
  }
  if (opts?.caseInsensitive) {
    const lowerRel = relPath.toLowerCase();
    for (const candidate of candidates) {
      const re = globPatternToRegExp(candidate.toLowerCase());
      if (re?.test(lowerRel)) {
        return true;
      }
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
  const matchOpts = opts?.caseInsensitive ? { caseInsensitive: true } : undefined;
  const hits = candidates.filter((rel) => matchGlobPattern(rel, pattern, matchOpts));
  // info 字典序排序（大小写不敏感，确定性输出）
  hits.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return {
    hits: hits.slice(0, limit),
    totalMatches: hits.length,
  };
}

/** 单条 grep 输出行 */
export type GrepHit = {
  /** 工作区相对路径 */
  path: string;
  /** 行号（1 起；files_with_matches 占位为 0） */
  line: number;
  /** 行文本（截断至 200 字符） */
  text: string;
  /** 是否命中行（false = 上下文行） */
  isMatch: boolean;
};

/** grep 输出模式（对齐 ripgrep） */
export type GrepOutputMode = 'content' | 'files_with_matches' | 'count';

/** grep 输入选项（对齐 Async Grep 工具参数面） */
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
        text: (m[0].length > 200 ? `${m[0].slice(0, 200)}…` : m[0]).replace(/\r?\n/g, '\\n'),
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
    text: row.line.length > 200 ? `${row.line.slice(0, 200)}…` : row.line,
    isMatch: row.isMatch,
  }));
}

/**
 * grep 输出格式化（ripgrep 风格 path:line: text；上下文行用 path-line- text；连续段间 -- 分隔）
 */
export function formatGrepHits(hits: GrepHit[]): string {
  if (hits.length === 0) {
    return 'No matches.';
  }
  const lines: string[] = [];
  let prevPath: string | null = null;
  let prevLine = -1;
  let hadGap = false;
  for (const h of hits) {
    // info files_with_matches 占位行：仅输出路径
    if (h.line === 0 && h.text === '') {
      lines.push(h.path);
      prevPath = h.path;
      prevLine = -1;
      hadGap = false;
      continue;
    }
    // info 同文件内不连续窗口之间补 -- 分隔（跨文件不重复分隔）
    if (h.path === prevPath && prevLine >= 0 && h.line > prevLine + 1 && !hadGap) {
      lines.push('--');
    }
    const sep = h.isMatch ? ':' : '-';
    const lineNo = h.line > 0 ? `${h.line}` : '';
    lines.push(lineNo ? `${h.path}${sep}${lineNo}${sep} ${h.text}` : `${h.path}${sep} ${h.text}`);
    prevPath = h.path;
    prevLine = h.line;
    hadGap = h.path === prevPath;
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

/** 行尾空白剥离（层四容差匹配用） */
function stripTrailingWhitespace(line: string): string {
  return line.replace(/[ \t]+$/, '');
}

/**
 * 精确编辑匹配解析（四层降级，对齐 Async Edit 工具容差语义）：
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
  // info 层二：CRLF 适配（模型按 LF 提供多行文本，文件为 CRLF）
  const fileHasCrlf = fileText.includes('\r\n');
  if (fileHasCrlf && !oldString.includes('\r')) {
    const crlfOld = oldString.replace(/\n/g, '\r\n');
    const crlfNew = newString.replace(/\n/g, '\r\n');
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
  // info 层四：行尾空白容差（逐行 rstrip 后窗口匹配；命中窗口原文替换，替换文本按文件行尾风格重建）
  const fileLines = fileText.split('\n');
  const oldLines = oldString.replace(/\r\n/g, '\n').split('\n');
  if (oldLines.length > 0 && oldLines.length <= fileLines.length) {
    const oldTrimmed = oldLines.map(stripTrailingWhitespace);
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
        const windowText = fileLines.slice(start, start + oldLines.length).join('\n');
        const newLines = newString.replace(/\r\n/g, '\n').split('\n');
        const matchedNew = newLines.join(fileHasCrlf ? '\r\n' : '\n');
        return { matchedOld: windowText, matchedNew, strategy: 'trailing-trimmed' };
      }
    }
  }
  return null;
}
