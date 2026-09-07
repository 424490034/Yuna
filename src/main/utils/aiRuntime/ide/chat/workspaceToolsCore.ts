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

/**
 * 极简 glob 匹配（** 跨目录、* 单段、? 单字符；仅覆盖文件名查找场景）
 * @param relPath 工作区相对路径（/ 分隔）
 * @param pattern glob 模式（/ 分隔）
 */
export function matchGlobPattern(relPath: string, pattern: string): boolean {
  // info 转正则：** → 匹配零或多段（含边界斜杠折叠）；* → 段置任意；? → 单字符；其余字面量
  const escape = (s: string): string => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const segs = pattern.split('/');
  let re = '';
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (seg === '**') {
      // info '**' 吞并相邻斜杠：a/**/b 等价 a/b、a/x/b、a/x/y/b
      re += '(?:[^/]+/)*';
      if (i === 0 && segs.length > 1) {
        continue;
      }
      if (i === segs.length - 1 && re.endsWith('/')) {
        re = re.slice(0, -1);
      }
      continue;
    }
    const part = escape(seg).replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
    re += part;
    if (i < segs.length - 1) {
      re += '/';
    }
  }
  return new RegExp(`^${re}$`).test(relPath);
}

/** glob 过滤（纯函数：候选路径列表 → 命中列表，超上限截断） */
export function filterGlobMatches(
  candidates: string[],
  pattern: string,
  limit = GLOB_MAX_RESULTS,
): string[] {
  const hits: string[] = [];
  for (const rel of candidates) {
    if (matchGlobPattern(rel, pattern)) {
      hits.push(rel);
      if (hits.length >= limit) {
        break;
      }
    }
  }
  return hits;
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
