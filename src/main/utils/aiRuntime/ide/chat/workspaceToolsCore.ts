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

/** 单文件内容读取上限（字节；防超大文件灌爆上下文） */
export const READ_MAX_BYTES = 512 * 1024;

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

/** 读取分页裁剪（1 起行号；返回带行号前缀的正文与是否截断） */
export function renderReadFileWithLineNumbers(
  content: string,
  offset: number,
  limit: number,
): { text: string; truncated: boolean; totalLines: number } {
  const lines = content.split(/\r?\n/);
  const start = Math.max(0, Math.floor(offset) - 1);
  const safeLimit = Math.min(Math.max(1, Math.floor(limit) || READ_DEFAULT_LIMIT), READ_DEFAULT_LIMIT);
  const slice = lines.slice(start, start + safeLimit);
  const text = slice.map((line, i) => `${String(start + i + 1).padStart(5, ' ')}→${line}`).join('\n');
  return {
    text,
    truncated: start + slice.length < lines.length,
    totalLines: lines.length,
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

/** 单条 grep 命中 */
export type GrepHit = {
  /** 工作区相对路径 */
  path: string;
  /** 行号（1 起） */
  line: number;
  /** 命中行文本（截断至 200 字符） */
  text: string;
};

/** grep 输入选项（常用考数子集） */
export type GrepOptions = {
  /** 大小写不敏感 */
  caseInsensitive?: boolean;
  /** 每文件命中上限（默认 10） */
  maxPerFile?: number;
  /** 仅返回命中文件名列表 */
  filesWithMatches?: boolean;
};

/** 单行 grep 判定（编译一次正则，非法模式返回 null） */
export function compileGrepRegExp(
  pattern: string,
  caseInsensitive: boolean,
): RegExp | null {
  try {
    return new RegExp(pattern, caseInsensitive ? 'i' : '');
  } catch {
    return null;
  }
}

/**
 * 文件内容 grep 扫描（纯函数：内容 → 命中列表；不做 IO）
 * @param relPath 工作区相对路径
 * @param content 文件文本内容
 * @param re 已编译正则
 * @param options 输出选项
 */
export function grepFileContent(
  relPath: string,
  content: string,
  re: RegExp,
  options: GrepOptions = {},
): GrepHit[] {
  if (options.filesWithMatches) {
    return re.test(content) ? [{ path: relPath, line: 0, text: '' }] : [];
  }
  const maxPerFile = options.maxPerFile ?? 10;
  const hits: GrepHit[] = [];
  const lines = content.split(/\r?\n/).slice(0, 5000);
  for (let i = 0; i < lines.length && hits.length < maxPerFile; i += 1) {
    const line = lines[i];
    if (re.test(line)) {
      hits.push({
        path: relPath,
        line: i + 1,
        text: line.length > 200 ? `${line.slice(0, 200)}…` : line,
      });
    }
  }
  return hits;
}

/** grep 结果格式化（对齐 ripgrep 风格 path:line: text） */
export function formatGrepHits(hits: GrepHit[]): string {
  if (hits.length === 0) {
    return 'No matches.';
  }
  return hits
    .map((h) => (h.line > 0 ? `${h.path}:${h.line}: ${h.text}` : h.path))
    .join('\n');
}
