/**
 * edit 工具 input 载荷路径提取与重写纯核心（主进程/渲染层共享，覆盖各 edit 正文方言）。
 */
/** edit input 路径方言标识 */
type EditInputPathDialect = 'sloppy' | 'legacy-sloppy' | 'apply-patch' | 'hashline' | 'magic';

/** 定位到的文件路径及可替换区间 */
interface EditInputPathLocation {
  /** 命中的载荷方言 */
  dialect: EditInputPathDialect;
  /** 规范化后的路径文本（去掉引号与首尾空白） */
  path: string;
  /** 原始路径 token 起始 UTF-16 偏移 */
  start: number;
  /** 原始路径 token 结束 UTF-16 偏移 */
  end: number;
  /** 原始路径是否为 JSON 引号形态 */
  quoted: boolean;
}
/** 路径提取与重写选项 */
export interface EditInputPathOptions {
  allowMagic?: boolean; // 是否识别 magic `# path` 段头（默认开启；主进程顶层按需关闭）
}
/** magic 代码围栏行（与 magicSectionsCore 口径一致） */
const MAGIC_FENCE_RE = /^\s*```/;
/** 4 位十六进制 hashline 快照标签 */
const HASHLINE_TAG_RE = /^[0-9a-fA-F]{4}$/;
/** apply_patch 文件头（宽松容忍空白） */
const APPLY_PATCH_HEADER_RE = /^\*{3}[ \t]+(Add|Update|Delete)[ \t]+File[ \t]*:[ \t]*(.*)$/i;
/** 旧内联 sloppy 文件头（*** Edit File: 或不带冒号形态） */
const LEGACY_SLOPPY_HEADER_RE = /^\*{3}[ \t]+Edit[ \t]+File(?::|[ \t]|$)[ \t]*(.*)$/iu;
/** 检测路径中的孤立右方括号（与 Rust hashline header 校验同口径） */
function hasOrphanClosingBracket(value: string): boolean {
  let depth = 0;
  for (const ch of value) {
    if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      if (depth === 0) return true;
      depth -= 1;
    }
  }
  return false;
}

/** 解析 JSON 引号路径（"a b.ts" → a b.ts）；非法或空串返回 null */
function parseQuotedPath(token: string): { path: string; quoted: true } | null {
  if (!token.startsWith('"')) return null;
  try {
    const parsed: unknown = JSON.parse(token);
    if (typeof parsed === 'string' && parsed.trim() !== '') {
      return { path: parsed.trim(), quoted: true };
    }
  } catch {
    // 引号未闭合/转义非法：不视为有效文件头
  }
  return null;
}

/** 解析 sloppy 新方言 @@:open <path> 列零行头 */
function matchSloppyOpen(line: string, offset: number): EditInputPathLocation | null {
  const prefix = '@@:open';
  if (!line.startsWith(prefix)) return null;
  const after = line.slice(prefix.length);
  if (after !== '' && after[0] !== ' ' && after[0] !== '\t') return null;
  const rest = after.trim();
  if (!rest) return null;
  const leading = after.length - after.trimStart().length;
  const start = offset + prefix.length + leading;
  const end = start + rest.length;
  if (rest.startsWith('"')) {
    const quoted = parseQuotedPath(rest);
    return quoted ? { dialect: 'sloppy', path: quoted.path, start, end, quoted: true } : null;
  }
  return { dialect: 'sloppy', path: rest, start, end, quoted: false };
}

/** 解析 apply_patch / 旧内联 sloppy 的 *** ... File: <path> 行头 */
function matchPatchHeader(line: string, offset: number): EditInputPathLocation | null {
  // apply_patch 头按列零识别，避免 hunk 上下文行（以空格开头）被误判为多文件头
  const patchMatch = APPLY_PATCH_HEADER_RE.exec(line);
  if (patchMatch) {
    const restRaw = patchMatch[2] ?? '';
    const token = restRaw.trimEnd();
    if (!token) return null;
    const start = offset + patchMatch[0].length - restRaw.length;
    const end = start + token.length;
    if (token.startsWith('"')) {
      const quoted = parseQuotedPath(token);
      return quoted ? { dialect: 'apply-patch', path: quoted.path, start, end, quoted: true } : null;
    }
    return { dialect: 'apply-patch', path: token.trim(), start, end, quoted: false };
  }
  const trimmed = line.trimStart();
  const legacyMatch = LEGACY_SLOPPY_HEADER_RE.exec(trimmed);
  if (!legacyMatch) return null;
  const lineStart = offset + (line.length - trimmed.length);
  const restRaw = legacyMatch[1] ?? '';
  const tokenRaw = restRaw.trimEnd();
  if (!tokenRaw) return null;
  const tokenStart = lineStart + legacyMatch[0].length - restRaw.length;
  const allSuffix = /^(.*?)[ \t]+all$/iu.exec(tokenRaw);
  const token = allSuffix && allSuffix[1]?.trim() ? allSuffix[1].trimEnd() : tokenRaw;
  const end = tokenStart + token.length;
  if (token.startsWith('"')) {
    const quoted = parseQuotedPath(token);
    return quoted ? { dialect: 'legacy-sloppy', path: quoted.path, start: tokenStart, end, quoted: true } : null;
  }
  return { dialect: 'legacy-sloppy', path: token.trim(), start: tokenStart, end, quoted: false };
}

/** 解析 hashline 文件头行 [<path>#<4hex>] / [<path>] */
function matchHashlineHeader(line: string, offset: number): EditInputPathLocation | null {
  const trimmedEnd = line.trimEnd();
  const content = trimmedEnd.trimStart();
  if (!content.startsWith('[') || !content.endsWith(']')) return null;
  const body = content.slice(1, -1);
  if (!body) return null;
  let pathRaw = body;
  const hashIndex = body.lastIndexOf('#');
  if (hashIndex >= 0) {
    const pathPart = body.slice(0, hashIndex);
    const tag = body.slice(hashIndex + 1);
    if (!pathPart || !HASHLINE_TAG_RE.test(tag)) return null;
    pathRaw = pathPart;
  }
  if (hasOrphanClosingBracket(pathRaw)) return null;
  const path = pathRaw.trim();
  if (!path) return null;
  const start = offset + (trimmedEnd.length - content.length) + 1;
  return { dialect: 'hashline', path, start, end: start + pathRaw.length, quoted: false };
}

/** 解析 magic 段落头 # <path>（只认围栏外的行） */
function matchMagicHeader(line: string, offset: number): EditInputPathLocation | null {
  const match = /^#( +)(\S.*?)[ \t]*$/.exec(line);
  if (!match) return null;
  const path = (match[2] ?? '').trimEnd();
  if (!path) return null;
  const start = offset + 1 + (match[1]?.length ?? 0);
  return { dialect: 'magic', path, start, end: start + path.length, quoted: false };
}

/** 同一行按固定顺序尝试各方言文件头 */
function matchAnyLine(line: string, offset: number): EditInputPathLocation | null {
  return (
    matchSloppyOpen(line, offset) ??
    matchPatchHeader(line, offset) ??
    matchHashlineHeader(line, offset) ??
    matchMagicHeader(line, offset)
  );
}

/** 按指定方言匹配一行文件头 */
function matchLineByDialect(
  line: string,
  offset: number,
  dialect: EditInputPathDialect,
): EditInputPathLocation | null {
  switch (dialect) {
    case 'sloppy':
      return matchSloppyOpen(line, offset);
    case 'apply-patch':
    case 'legacy-sloppy': {
      const location = matchPatchHeader(line, offset);
      return location?.dialect === dialect ? location : null;
    }
    case 'hashline':
      return matchHashlineHeader(line, offset);
    case 'magic':
      return matchMagicHeader(line, offset);
  }
}

/** 定位首个文件头：按出现顺序取最早命中，忽略代码围栏内行 */
function locateEditInputPath(
  input: string,
  options?: EditInputPathOptions,
): EditInputPathLocation | null {
  if (!input) return null;
  const allowMagic = options?.allowMagic !== false;
  let offset = 0;
  let fenced = false;
  for (const rawLine of input.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (!fenced) {
      const match = matchAnyLine(line, offset);
      // 首个文件头确认方言：若为 magic 且被禁用，直接视为无头，继续扫正文会误判
      if (match) return match.dialect === 'magic' && !allowMagic ? null : match;
    }
    if (MAGIC_FENCE_RE.test(line)) fenced = !fenced;
    offset += rawLine.length + 1;
  }
  return null;
}

/** 从 edit 工具 input 载荷提取首个目标文件路径；无法识别返回空串 */
export function extractEditInputPath(input: string, options?: EditInputPathOptions): string {
  return locateEditInputPath(input, options)?.path ?? '';
}

/** 提取同一载荷中所有文件头路径（按出现顺序去重，用于多文件白名单校验） */
export function extractEditInputPaths(input: string, options?: EditInputPathOptions): string[] {
  const first = locateEditInputPath(input, options);
  if (!first) return [];
  const paths: string[] = [];
  const seen = new Set<string>();
  let offset = 0;
  let fenced = false;
  for (const rawLine of input.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (!fenced) {
      const location = matchLineByDialect(line, offset, first.dialect);
      if (location && !seen.has(location.path)) {
        seen.add(location.path);
        paths.push(location.path);
      }
    }
    if (MAGIC_FENCE_RE.test(line)) fenced = !fenced;
    offset += rawLine.length + 1;
  }
  return paths;
}

/** 根据定位结果编码写回路径 token；无法安全编码返回 null */
function encodePathToken(location: EditInputPathLocation, newPath: string): string | null {
  if (location.quoted) return JSON.stringify(newPath);
  if (/[\r\n]/.test(newPath)) return null;
  const needsQuote =
    (location.dialect === 'sloppy' || location.dialect === 'legacy-sloppy') &&
    (/(?:^|\s)all$/iu.test(newPath) || /\s/.test(newPath));
  return needsQuote ? JSON.stringify(newPath) : newPath;
}

/** 以新路径重写 edit input 载荷中的首个文件路径，保留其余正文与行尾 */
export function rewriteEditInputPath(
  input: string,
  newPath: string,
  options?: EditInputPathOptions,
): string {
  const path = newPath.trim();
  if (!input || !path) return input;
  const location = locateEditInputPath(input, options);
  if (!location) return input;
  const replacement = encodePathToken(location, path);
  if (replacement === null) return input;
  return input.slice(0, location.start) + replacement + input.slice(location.end);
}
