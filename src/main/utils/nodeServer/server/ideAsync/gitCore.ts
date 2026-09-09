/**
 * 源代码管理纯逻辑层：git 失败归类、porcelain 解析、diff 切分、路径互逆映射、
 * 分支名校验与分支列表解析。与 gitRpc.ts（RPC 壳）分离便于单测。
 */

import path from 'node:path';

/** execFile 类错误（附加 code/stderr/stdout 字段） */
type ExecFileLikeError = Error & {
  code?: string;
  stderr?: string;
  stdout?: string;
};

export type GitFailureKind = 'missing' | 'not_repo' | 'unknown';

/** git 未安装固定文案（渲染层 classifyGitUnavailableReason 依赖该文案归类 missing） */
export const GIT_MISSING_MESSAGE = 'Git is not installed';
/** 非仓库固定文案（渲染层依赖该文案归类 not_repo） */
export const GIT_NOT_REPO_MESSAGE = 'Current workspace is not a Git repository';

/** 从错误对象提取 message/stderr/stdout 合并文本 */
export function gitErrorText(error: unknown): string {
  if (error instanceof Error) {
    const extra = error as ExecFileLikeError;
    return [error.message, extra.stderr, extra.stdout].filter(Boolean).join('\n');
  }
  return String(error);
}

/** git 失败归类：missing（未安装/找不到命令）/ not_repo（非仓库）/ unknown */
export function classifyGitFailure(error: unknown): GitFailureKind {
  const text = gitErrorText(error);
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  if (
    code === 'ENOENT' ||
    /\bENOENT\b/i.test(text) ||
    /\bnot found\b/i.test(text) ||
    /\bspawn\s+git(?:\.exe)?\b/i.test(text) ||
    /\bgit(?:\.exe)?\b.*\bnot recognized\b/i.test(text) ||
    /\bcannot find the file specified\b/i.test(text)
  ) {
    return 'missing';
  }
  if (/not a git repository/i.test(text)) {
    return 'not_repo';
  }
  return 'unknown';
}

/** 失败归类 → 用户可读文案（unknown 回退 fallback） */
export function normalizeGitFailureMessage(
  error: unknown,
  fallback = 'Git command failed',
): string {
  switch (classifyGitFailure(error)) {
    case 'missing':
      return GIT_MISSING_MESSAGE;
    case 'not_repo':
      return GIT_NOT_REPO_MESSAGE;
    default:
      return fallback;
  }
}

/**
 * 判定 diff 块是否为二进制：仅按行首元数据行匹配。
 * 不得用无锚定正则扫全块——diff 内容（+/- 行）中的字面代码文本（如本项目的
 * binary 判定代码自身）会造成自匹配误判。
 */
export function isBinaryDiffChunk(chunk: string): boolean {
  return /^Binary files .* differ/mi.test(chunk) || /^GIT binary patch/mi.test(chunk);
}

/** 统计 unified diff 文本中的 +/- 行数（忽略 diff 头与 hunk 头） */
export function countDiffLineStats(diff: string): {
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;
  for (const line of diff.split('\n')) {
    if (
      line.startsWith('+++') ||
      line.startsWith('---') ||
      line.startsWith('@@') ||
      line.startsWith('diff ')
    ) {
      continue;
    }
    if (line.startsWith('+')) {
      additions += 1;
    } else if (line.startsWith('-')) {
      deletions += 1;
    }
  }
  return { additions, deletions };
}

/** 将一次全量 diff 文本按文件头切分为 repo 相对路径 → diff 块映射 */
export function splitUnifiedDiff(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const text = raw.replace(/^\uFEFF/, '');
  if (!text.trim()) {
    return out;
  }
  const lines = text.split(/\r?\n/);
  let buf: string[] = [];
  const flush = (): void => {
    if (buf.length === 0) {
      return;
    }
    const chunk = buf.join('\n');
    const head = buf[0] ?? '';
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(head);
    if (m) {
      const key = (m[2] ?? '').replace(/\\/g, '/').replace(/^\.\/+/, '');
      out[key] = chunk;
    }
    buf = [];
  };
  for (const line of lines) {
    if (line.startsWith('diff --git ') && buf.length > 0) {
      flush();
    }
    buf.push(line);
  }
  flush();
  return out;
}

/** 解析 porcelain v1 行的路径（处理重命名箭头、引号包裹与引号内转义） */
export function parsePorcelainPath(rawPath: string): string {
  let filePath = rawPath.trim();
  if (filePath.includes(' -> ')) {
    filePath = filePath.split(' -> ').pop() ?? filePath;
  }
  if (filePath.startsWith('"') && filePath.endsWith('"') && filePath.length >= 2) {
    filePath = filePath.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return filePath;
}

/** porcelain XY → 徽标字母（?? → U，!! → I，其余按 M>D>A>R>C>U>T 优先级） */
export function statusLabelFromXy(xy: string): string {
  if (xy === '??') {
    return 'U';
  }
  if (xy === '!!') {
    return 'I';
  }
  const i = xy[0] ?? ' ';
  const w = xy[1] ?? ' ';
  if (w === 'M' || i === 'M') {
    return 'M';
  }
  if (w === 'D' || i === 'D') {
    return 'D';
  }
  if (w === 'A' || i === 'A') {
    return 'A';
  }
  if (w === 'R' || i === 'R') {
    return 'R';
  }
  if (w === 'C' || i === 'C') {
    return 'C';
  }
  if (w === 'U' || i === 'U') {
    return 'U';
  }
  if (w === 'T' || i === 'T') {
    return 'T';
  }
  return '•';
}

/**
 * 仓库相对路径 → 工作区相对路径
 * 工作区为仓库子目录时，porcelain 输出为仓库根相对路径，需映射回工作区视角
 * 仓库外路径（如工作区上方文件变更）返回 null 由调用方跳过
 */
export function repoRelToWsRel(
  repoRel: string,
  root: string,
  topLevel: string,
): string | null {
  if (root === topLevel) {
    return repoRel;
  }
  const abs = path.resolve(topLevel, repoRel);
  const rel = path.relative(root, abs).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return rel;
}

/**
 * 工作区相对路径 → 仓库相对路径
 * 工作区为仓库子目录时，diff/checkout 等命令需以仓库根视角指定路径
 */
export function wsRelToRepoRel(
  wsRel: string,
  root: string,
  topLevel: string,
): string {
  if (root === topLevel) {
    return wsRel;
  }
  const abs = path.resolve(root, wsRel);
  const rel = path.relative(topLevel, abs).replace(/\\/g, '/');
  return rel.startsWith('..') ? wsRel : rel;
}

/** 分支名安全校验：防 git 选项注入（- 开头会被解析为命令选项） */
export function assertSafeBranchSegment(name: string): string {
  const n = name.trim();
  if (!n || n.length > 240) {
    throw new Error('Invalid branch name');
  }
  if (/[\n\r\0]/.test(n) || n.startsWith('-') || n.includes('..')) {
    throw new Error('Invalid branch name');
  }
  return n;
}

/** `git branch --list` 输出解析：星标提取当前分支，排除 detached 行（"(HEAD detached …)"） */
export function parseBranchList(out: string): {
  branches: string[];
  current: string;
} {
  const branches: string[] = [];
  let currentFromStar = '';
  for (const line of out.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const isCur = trimmed.startsWith('*');
    const name = trimmed.replace(/^\*\s+/, '').trim();
    if (!name || name.startsWith('(')) {
      continue;
    }
    if (isCur) {
      currentFromStar = name;
    }
    branches.push(name);
  }
  return { branches, current: currentFromStar };
}
