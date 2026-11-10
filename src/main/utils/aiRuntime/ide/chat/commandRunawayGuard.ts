/**
 * commandRunawayGuard — 失控递归扫描命令预检
 *
 * 目标：在执行前拦住「盘根/工作区外递归枚举」「递归扫描 node_modules/.git」
 * 「无文件名模式的 dir /s」这类会产出数十 MB 输出、并且几乎不可能收敛的命令。
 * 只做启发式拒绝，不替代权限审批；命中后返回可操作建议（改用 glob/grep 或限定路径）。
 */

import * as nodePath from 'node:path';

/** 命中失控扫描时的返回结构 */
export interface RunawayScanVerdict {
  /** 命中原因（面向模型的可读说明） */
  reason: string;
  /** 可操作建议 */
  suggestion: string;
}

/** 统一建议文案：引导改用 glob/grep 并限定范围 */
const RUNAWAY_SUGGESTION =
  '请改用 glob 工具（默认忽略 node_modules/.git），或在命令中限定目录与文件名模式；' +
  '确需全盘扫描时请让用户手动执行。';

/** 拆分复合命令段（引号内分隔符不切分） */
function splitCommandSegments(command: string): string[] {
  const segments: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < command.length; index += 1) {
    const ch = command[index];
    if (quote) {
      current += ch;
      if (ch === quote && command[index - 1] !== '\\') {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ';' || ch === '\n' || ch === '&' || ch === '|') {
      // info 双分隔符（&& / ||）整体视为一个边界
      if ((ch === '&' || ch === '|') && command[index + 1] === ch) {
        index += 1;
      }
      segments.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  segments.push(current);
  return segments.map((segment) => segment.trim()).filter(Boolean);
}

/** 引号感知的 shell 段内分词（保留引号，由 unquoteToken 去除） */
function tokenizeShellSegment(segment: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const ch of segment) {
    if (quote) {
      current += ch;
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) {
    tokens.push(current);
  }
  return tokens;
}

/** 去掉 token 两侧引号 */
function unquoteToken(token: string): string {
  return token.replace(/^["']+|["']+$/g, '').trim();
}

/** 解析相对路径基准目录（effectiveCwd 相对路径按工作区根解析） */
function resolveBaseCwd(baseCwd: string | undefined, workspaceRoot?: string): string {
  const base = workspaceRoot ?? process.cwd();
  if (!baseCwd) {
    return nodePath.resolve(base);
  }
  return nodePath.resolve(base, baseCwd);
}

/**
 * 判断路径是否指向盘根/用户主目录/UNC 根/工作区外
 * @param rawPath 原始路径 token（可为相对路径）
 * @param workspaceRoot 工作区根
 * @param baseCwd 相对路径的解析基准（复合命令的生效 cwd）
 */
function isBroadRoot(
  rawPath: string | undefined,
  workspaceRoot?: string,
  baseCwd?: string,
): boolean {
  const value = unquoteToken(rawPath ?? '');
  if (!value) {
    return true;
  }
  if (/^(?:[a-z]:[\\/]?|[\\/]|~|\$HOME|%USERPROFILE%)$/i.test(value)) {
    return true;
  }
  if (/^\\\\[^\\]+\\[^\\]+\\?$/.test(value)) {
    return true;
  }
  if (!workspaceRoot) {
    return false;
  }
  const root = nodePath.resolve(workspaceRoot);
  const resolved = nodePath.resolve(resolveBaseCwd(baseCwd, workspaceRoot), value);
  const rel = nodePath.relative(root, resolved);
  return rel.startsWith('..') || nodePath.isAbsolute(rel);
}

/** 判断路径是否就是工作区根（非盘根，但递归等于扫全工作区） */
function isWorkspaceRoot(
  rawPath: string | undefined,
  workspaceRoot?: string,
  baseCwd?: string,
): boolean {
  const value = unquoteToken(rawPath ?? '');
  if (!workspaceRoot || !value) {
    return false;
  }
  return (
    nodePath.resolve(resolveBaseCwd(baseCwd, workspaceRoot), value) ===
    nodePath.resolve(workspaceRoot)
  );
}

/** 判断 token 是否带文件名模式（通配符或扩展名） */
function hasNamePattern(tokens: readonly string[]): boolean {
  return tokens.some((token) => /[*?]/.test(token) || /\.\w+$/.test(unquoteToken(token)));
}

/** 判断 token 是否限定了工作区内的子路径（含目录名或路径分隔符，排除盘根/工作区根） */
function hasScopedPath(
  tokens: readonly string[],
  workspaceRoot?: string,
  baseCwd?: string,
): boolean {
  return tokens.some((token) => {
    const value = unquoteToken(token);
    if (!value) {
      return false;
    }
    // info 通配符 token 取目录前缀判定：src\*.ts 仍算限定子目录，*.ts 不算
    let pathValue = value;
    if (/[*?]/.test(value)) {
      pathValue = value
        .split(/[*?]/)[0]
        .replace(/[\\/][^\\/]*$/, '');
      if (!pathValue) {
        return false;
      }
    }
    return (
      !isBroadRoot(pathValue, workspaceRoot, baseCwd) &&
      !isWorkspaceRoot(pathValue, workspaceRoot, baseCwd)
    );
  });
}

/** 选取递归扫描根：优先显式路径操作数，否则回落到复合命令的生效 cwd */
function pickScanRoot(
  operands: readonly string[],
  fallbackRoot?: string,
): string | undefined {
  for (let index = operands.length - 1; index >= 0; index -= 1) {
    const value = unquoteToken(operands[index]);
    if (/[\\/]/.test(value) || /^[a-z]:/i.test(value)) {
      return value;
    }
  }
  return fallbackRoot;
}

/** 读取 cd/chdir/pushd/Set-Location 的目标目录（复合命令的生效 cwd） */
function readCdTarget(segment: string): string | undefined {
  const match = /^\s*(?:cd|chdir|pushd|Set-Location)\b\s+(?:\/d\s+)?(.+)$/i.exec(segment);
  if (!match) {
    return undefined;
  }
  return unquoteToken(tokenizeShellSegment(match[1])[0] ?? '');
}

/** 检测 Windows dir /s（递归枚举） */
function detectWindowsDir(
  segment: string,
  workspaceRoot?: string,
  baseCwd?: string,
): RunawayScanVerdict | null {
  if (!/^\s*dir\b/i.test(segment)) {
    return null;
  }
  // info 非递归枚举（无 /s）体积可控，放行
  if (!/(?:^|\s)\/s(?:\s|$)/i.test(segment)) {
    return null;
  }
  const tokens = tokenizeShellSegment(segment);
  const operands = tokens.slice(1).filter((token) => !token.startsWith('/'));
  const target = pickScanRoot(operands, baseCwd);
  if (isBroadRoot(target, workspaceRoot, baseCwd) || !hasNamePattern(operands)) {
    return {
      reason: '递归目录枚举（dir /s）没有限定到工作区内的小范围或缺少文件名模式',
      suggestion: RUNAWAY_SUGGESTION,
    };
  }
  return null;
}

/** 检测 find 递归扫描 */
function detectFind(
  segment: string,
  workspaceRoot?: string,
  baseCwd?: string,
): RunawayScanVerdict | null {
  if (!/^\s*find\b/i.test(segment)) {
    return null;
  }
  const tokens = tokenizeShellSegment(segment).slice(1);
  // info 跳过前置 -L/-H/-P 选项，取第一个非选项 token 作为扫描根；缺根即默认当前目录
  let index = 0;
  while (index < tokens.length && /^-(?:L|H|P)$/.test(tokens[index])) {
    index += 1;
  }
  const root =
    (tokens[index] && !tokens[index].startsWith('-') ? tokens[index] : undefined) ??
    baseCwd;
  const hasFilter = tokens.some((token) =>
    /^-(?:name|iname|path|ipath|regex|iregex)$/i.test(token),
  );
  if (!root || isBroadRoot(root, workspaceRoot, baseCwd) || !hasFilter) {
    return {
      reason: 'find 缺少限定根目录或缺少 -name/-path/-type 过滤条件，可能扫描整个工作区或盘根',
      suggestion: RUNAWAY_SUGGESTION,
    };
  }
  if (/(?:^|[\\/])node_modules(?:[\\/]|$)|(?:^|[\\/])\.git(?:[\\/]|$)/i.test(root)) {
    return {
      reason: 'find 扫描根指向 node_modules/.git，输出量不可控',
      suggestion: RUNAWAY_SUGGESTION,
    };
  }
  return null;
}

/** 检测 Windows findstr /s（递归内容搜索） */
function detectFindstr(
  segment: string,
  workspaceRoot?: string,
  baseCwd?: string,
): RunawayScanVerdict | null {
  if (!/^\s*findstr\b/i.test(segment)) {
    return null;
  }
  if (!/(?:^|\s)\/s(?:\s|$)/i.test(segment)) {
    return null;
  }
  const operands = tokenizeShellSegment(segment)
    .slice(1)
    .filter((token) => !token.startsWith('/'));
  const target = operands[operands.length - 1];
  if (!hasScopedPath(operands, workspaceRoot, baseCwd) || isBroadRoot(target, workspaceRoot, baseCwd)) {
    return {
      reason: 'findstr /s 没有限定到工作区内的子目录，会递归扫描 node_modules 等大目录',
      suggestion: RUNAWAY_SUGGESTION,
    };
  }
  return null;
}

/** 检测 grep -r / rg 无路径或盘根扫描 */
function detectRecursiveGrep(
  segment: string,
  workspaceRoot?: string,
  baseCwd?: string,
): RunawayScanVerdict | null {
  const isGrep = /^\s*grep\b/i.test(segment);
  const isRg = /^\s*rg\b/i.test(segment);
  if (!isGrep && !isRg) {
    return null;
  }
  const tokens = tokenizeShellSegment(segment).slice(1);
  // info rg 默认遵循 gitignore；只有显式关闭忽略且无有效路径时才判定失控
  if (isRg && /(?:^|\s)(?:-u{1,3}|--unrestricted|--no-ignore|--hidden)(?:\s|$)/i.test(segment)) {
    const operands = tokens.filter((token) => !token.startsWith('-'));
    const pathToken = operands[1] ?? baseCwd;
    if (
      !pathToken ||
      isBroadRoot(pathToken, workspaceRoot, baseCwd) ||
      isWorkspaceRoot(pathToken, workspaceRoot, baseCwd)
    ) {
      return {
        reason: 'rg 关闭了忽略规则且没有限定工作区内路径，会扫描 node_modules/.git',
        suggestion: RUNAWAY_SUGGESTION,
      };
    }
    return null;
  }
  if (!isGrep) {
    return null;
  }
  const recursive = /(?:^|\s)-[a-z]*[rR][a-z]*(?:\s|$)/i.test(segment);
  if (!recursive) {
    return null;
  }
  const operands = tokens.filter((token) => !token.startsWith('-'));
  // info grep -r 的操作数：pattern [path...]；没有 path 或 path 过宽/就是工作区根即拒绝
  const path = operands[1] ?? baseCwd;
  if (
    !path ||
    isBroadRoot(path, workspaceRoot, baseCwd) ||
    isWorkspaceRoot(path, workspaceRoot, baseCwd)
  ) {
    return {
      reason: 'grep -r 没有限定工作区内子目录，会递归扫描整个工作区或盘根',
      suggestion: RUNAWAY_SUGGESTION,
    };
  }
  return null;
}

/** 检测 PowerShell Get-ChildItem -Recurse */
function detectPowerShellRecurse(
  segment: string,
  workspaceRoot?: string,
  baseCwd?: string,
): RunawayScanVerdict | null {
  if (!/\bGet-ChildItem\b/i.test(segment) || !/(?:^|\s)-Recurse(?:\s|$)/i.test(segment)) {
    return null;
  }
  const operand =
    tokenizeShellSegment(segment)
      .slice(1)
      .find((token) => !token.startsWith('-')) ?? baseCwd;
  if (!operand || isBroadRoot(operand, workspaceRoot, baseCwd)) {
    return {
      reason: 'Get-ChildItem -Recurse 没有限定工作区内路径，会递归扫描盘根或整盘',
      suggestion: RUNAWAY_SUGGESTION,
    };
  }
  return null;
}

/**
 * 检测命令是否属于失控递归扫描
 * @param command 原始命令
 * @param options.workspaceRoot 工作区根（用于判断路径是否越界）
 * @param options.baseCwd 命令起始 cwd（run_command 的 cwd / 终端会话 cwd）
 * @returns 命中返回原因与建议；未命中返回 null
 */
export function detectRunawayScanCommand(
  command: string,
  options?: { workspaceRoot?: string; baseCwd?: string },
): RunawayScanVerdict | null {
  const segments = splitCommandSegments(command);
  const workspaceRoot = options?.workspaceRoot;
  // info 复合命令的生效 cwd：缺省为命令起始 cwd / 工作区根；`cd /d d:\code && dir /s ...` 按 cd 后目录判定
  let effectiveCwd: string | undefined = options?.baseCwd ?? workspaceRoot;
  for (const segment of segments) {
    const cdTarget = readCdTarget(segment);
    if (cdTarget) {
      effectiveCwd = cdTarget;
      continue;
    }
    const verdict =
      detectWindowsDir(segment, workspaceRoot, effectiveCwd) ??
      detectFind(segment, workspaceRoot, effectiveCwd) ??
      detectFindstr(segment, workspaceRoot, effectiveCwd) ??
      detectRecursiveGrep(segment, workspaceRoot, effectiveCwd) ??
      detectPowerShellRecurse(segment, workspaceRoot, effectiveCwd);
    if (verdict) {
      return verdict;
    }
  }
  return null;
}
