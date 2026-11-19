/**
 * OVNFS 虚拟路径映射核心
 *
 * 职责：在真实工作区目录与虚拟根路径之间双向映射，并在映射时完成根目录约束、
 * 路径穿越拒绝与符号链接越界检查。虚拟路径固定使用 POSIX 分隔符，
 * 真实路径始终按当前平台规范化。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

/** 虚拟挂载定义 */
export interface OvnfsVirtualMount {
  /** 真实工作区根目录（绝对路径） */
  workspaceRoot: string;
  /** 虚拟根路径（POSIX 风格且以 / 开头） */
  virtualRoot: string;
}

/** 路径映射错误码 */
export type OvnfsPathErrorCode = 'empty' | 'not_absolute' | 'outside_root' | 'parent_escape'
  | 'invalid_relative' | 'symlink_escape' | 'workspace_missing';

/** 路径映射成功结果 */
export interface OvnfsPathOk {
  /** 成功标记 */
  ok: true;
  /** 归一后的虚拟路径 */
  virtualPath: string;
  /** 归一后的工作区相对路径（POSIX 分隔符，根目录为空串） */
  relativePath: string;
  /** 映射得到的真实绝对路径 */
  absolutePath: string;
}

/** 路径映射失败结果 */
export interface OvnfsPathFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定错误码 */
  code: OvnfsPathErrorCode;
  /** 可读失败原因 */
  reason: string;
}

/** 路径映射结果 */
export type OvnfsPathResult = OvnfsPathOk | OvnfsPathFailure;

/** 统一路径分隔符并去除首尾空白 */
function normalizeSeparators(value: string): string {
  return value.trim().replace(/\\/g, '/');
}

/** 判断输入是否类似绝对路径（POSIX 或 Windows 盘符） */
function isAbsoluteLike(value: string): boolean {
  return /^[\\/]/.test(value) || /^[A-Za-z]:[\\/]/.test(value);
}

/** 解析虚拟路径片段并记录是否越界 */
function parseVirtualPath(value: string): { segments: string[]; escaped: boolean } {
  const segments: string[] = [];
  let escaped = false;
  for (const part of normalizeSeparators(value).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      // info 虚拟根之上再回退视为越界，不保留可被后续拼接利用的片段
      if (segments.length === 0) escaped = true;
      else segments.pop();
      continue;
    }
    segments.push(part);
  }
  return { segments, escaped };
}

/** 归一工作区相对路径并拒绝绝对输入与越界片段 */
function parseRelativePath(value: string): {
  ok: boolean;
  segments: string[];
  code?: OvnfsPathErrorCode;
  reason?: string;
} {
  if (typeof value !== 'string') {
    return { ok: false, segments: [], code: 'invalid_relative', reason: '相对路径必须是字符串' };
  }
  const trimmed = value.trim();
  if (isAbsoluteLike(trimmed)) {
    return { ok: false, segments: [], code: 'invalid_relative', reason: '相对路径不能是绝对路径' };
  }
  const parsed = parseVirtualPath(trimmed);
  if (parsed.escaped) {
    return { ok: false, segments: [], code: 'parent_escape', reason: '相对路径包含越界的 .. 片段' };
  }
  return { ok: true, segments: parsed.segments };
}

/** 按平台规则判断目标是否位于根目录内部（含根目录本身） */
export function isPathInsideRoot(root: string, target: string): boolean {
  const absoluteRoot = path.resolve(root);
  const absoluteTarget = path.resolve(target);
  const relative = path.relative(absoluteRoot, absoluteTarget);
  if (relative === '') return true;
  if (relative.startsWith('..') || path.isAbsolute(relative)) return false;
  return true;
}

/** 拼接虚拟根与片段 */
function joinVirtualSegments(rootSegments: readonly string[], segments: readonly string[]): string {
  const all = [...rootSegments, ...segments];
  return all.length === 0 ? '/' : `/${all.join('/')}`;
}

/** 构建稳定的失败结果 */
function failure(code: OvnfsPathErrorCode, reason: string): OvnfsPathFailure {
  return { ok: false, code, reason };
}

/**
 * 创建虚拟挂载定义
 *
 * 工作区根必须是绝对路径，虚拟根必须是 POSIX 绝对路径；两者都会归一化。
 *
 * @param input 原始挂载定义
 * @returns 归一后的挂载定义
 */
export function createVirtualMount(input: { workspaceRoot: string; virtualRoot: string }): OvnfsVirtualMount {
  const workspaceRoot = input.workspaceRoot.trim();
  if (!workspaceRoot || !path.isAbsolute(workspaceRoot)) {
    throw new Error('工作区根目录必须是绝对路径');
  }
  const virtualRootInput = normalizeSeparators(input.virtualRoot);
  if (!virtualRootInput.startsWith('/')) {
    throw new Error('虚拟根目录必须是以 / 开头的绝对路径');
  }
  // info 虚拟根不接受任何 .. 片段，避免归一后指向意料之外的命名空间
  if (virtualRootInput.split('/').some((part) => part === '..')) {
    throw new Error('虚拟根目录不能包含越界的 .. 片段');
  }
  const parsed = parseVirtualPath(virtualRootInput);
  if (parsed.escaped) {
    throw new Error('虚拟根目录不能包含越界的 .. 片段');
  }
  return {
    workspaceRoot: path.resolve(workspaceRoot),
    virtualRoot: joinVirtualSegments(parsed.segments, []),
  };
}

/**
 * 把工作区相对路径映射为虚拟路径与真实绝对路径
 *
 * @param input.mount 虚拟挂载
 * @param input.relativePath 工作区相对路径（允许空串表示根）
 * @returns 映射结果
 */
export function toVirtualPath(input: { mount: OvnfsVirtualMount; relativePath: string }): OvnfsPathResult {
  const parsed = parseRelativePath(input.relativePath);
  if (!parsed.ok) {
    return failure(parsed.code ?? 'invalid_relative', parsed.reason ?? '相对路径非法');
  }
  const absolutePath = path.resolve(input.mount.workspaceRoot, ...parsed.segments);
  if (!isPathInsideRoot(input.mount.workspaceRoot, absolutePath)) {
    return failure('outside_root', '相对路径越出工作区根目录');
  }
  const rootParsed = parseVirtualPath(input.mount.virtualRoot);
  return {
    ok: true,
    virtualPath: joinVirtualSegments(rootParsed.segments, parsed.segments),
    relativePath: parsed.segments.join('/'),
    absolutePath,
  };
}

/**
 * 把虚拟路径还原为工作区相对路径与真实绝对路径
 *
 * 只做词法约束，不访问文件系统；符号链接越界由 {@link resolveWorkspaceVirtualPath} 检查。
 *
 * @param input.mount 虚拟挂载
 * @param input.virtualPath 虚拟路径
 * @returns 映射结果
 */
export function toWorkspaceRelative(input: { mount: OvnfsVirtualMount; virtualPath: string }): OvnfsPathResult {
  if (typeof input.virtualPath !== 'string' || input.virtualPath.trim() === '') {
    return failure('empty', '虚拟路径不能为空');
  }
  const trimmed = input.virtualPath.trim();
  if (!isAbsoluteLike(trimmed)) {
    return failure('not_absolute', '虚拟路径必须是以 / 开头的绝对路径');
  }
  const parsed = parseVirtualPath(trimmed);
  if (parsed.escaped) {
    return failure('outside_root', '虚拟路径包含越界的 .. 片段');
  }
  const rootParsed = parseVirtualPath(input.mount.virtualRoot);
  const root = rootParsed.segments;
  const prefixMatches = root.length <= parsed.segments.length && root.every(
    (segment, index) => segment === parsed.segments[index],
  );
  if (!prefixMatches) {
    return failure('outside_root', '虚拟路径越出虚拟根目录');
  }
  const relativeSegments = parsed.segments.slice(root.length);
  const absolutePath = path.resolve(input.mount.workspaceRoot, ...relativeSegments);
  if (!isPathInsideRoot(input.mount.workspaceRoot, absolutePath)) {
    return failure('outside_root', '虚拟路径越出工作区根目录');
  }
  return {
    ok: true,
    virtualPath: joinVirtualSegments(root, relativeSegments),
    relativePath: relativeSegments.join('/'),
    absolutePath,
  };
}

/**
 * 解析目标真实路径；目标不存在时解析最近的已存在祖先并补回缺失片段
 *
 * @param target 目标绝对路径
 * @returns 可比较的真实路径
 */
async function resolveRealTarget(target: string): Promise<string> {
  let current = target;
  const tail: string[] = [];
  for (;;) {
    try {
      const real = await fs.realpath(current);
      return path.join(real, ...tail.reverse());
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') return target;
      const parent = path.dirname(current);
      if (parent === current) return target;
      tail.push(path.basename(current));
      current = parent;
    }
  }
}

/**
 * 解析虚拟路径并确认真实目标仍位于工作区根目录内
 *
 * 对已存在的符号链接会解析到真实位置，用于阻止链接逃逸。
 *
 * @param input.mount 虚拟挂载
 * @param input.virtualPath 虚拟路径
 * @returns 通过真实路径校验的映射结果
 */
export async function resolveWorkspaceVirtualPath(input: {
  mount: OvnfsVirtualMount;
  virtualPath: string;
}): Promise<OvnfsPathResult> {
  const mapped = toWorkspaceRelative(input);
  if (!mapped.ok) {
    return mapped;
  }
  let realRoot: string;
  try {
    realRoot = await fs.realpath(input.mount.workspaceRoot);
  } catch {
    return failure('workspace_missing', '工作区根目录不可访问');
  }
  const realTarget = await resolveRealTarget(mapped.absolutePath);
  if (!isPathInsideRoot(realRoot, realTarget)) {
    return failure('symlink_escape', '解析后的真实路径越出工作区根目录');
  }
  return mapped;
}
