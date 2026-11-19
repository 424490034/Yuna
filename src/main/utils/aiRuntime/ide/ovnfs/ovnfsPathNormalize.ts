/**
 * OVNFS 虚拟路径归一与双向映射
 *
 * 职责：完成分隔符归一、片段解析、根目录约束与词法映射，
 * 不访问文件系统；真实路径校验由路径核心负责。
 */
import path from 'node:path';
import type {
  OvnfsPathErrorCode,
  OvnfsPathFailure,
  OvnfsPathResult,
  OvnfsVirtualMount,
} from './ovnfsPathTypes';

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
export function createPathFailure(code: OvnfsPathErrorCode, reason: string): OvnfsPathFailure {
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
    return createPathFailure(parsed.code ?? 'invalid_relative', parsed.reason ?? '相对路径非法');
  }
  const absolutePath = path.resolve(input.mount.workspaceRoot, ...parsed.segments);
  if (!isPathInsideRoot(input.mount.workspaceRoot, absolutePath)) {
    return createPathFailure('outside_root', '相对路径越出工作区根目录');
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
 * 只做词法约束，不访问文件系统；符号链接越界由路径核心检查。
 *
 * @param input.mount 虚拟挂载
 * @param input.virtualPath 虚拟路径
 * @returns 映射结果
 */
export function toWorkspaceRelative(input: { mount: OvnfsVirtualMount; virtualPath: string }): OvnfsPathResult {
  if (typeof input.virtualPath !== 'string' || input.virtualPath.trim() === '') {
    return createPathFailure('empty', '虚拟路径不能为空');
  }
  const trimmed = input.virtualPath.trim();
  if (!isAbsoluteLike(trimmed)) {
    return createPathFailure('not_absolute', '虚拟路径必须是以 / 开头的绝对路径');
  }
  const parsed = parseVirtualPath(trimmed);
  if (parsed.escaped) {
    return createPathFailure('outside_root', '虚拟路径包含越界的 .. 片段');
  }
  const rootParsed = parseVirtualPath(input.mount.virtualRoot);
  const root = rootParsed.segments;
  const prefixMatches = root.length <= parsed.segments.length && root.every(
    (segment, index) => segment === parsed.segments[index],
  );
  if (!prefixMatches) {
    return createPathFailure('outside_root', '虚拟路径越出虚拟根目录');
  }
  const relativeSegments = parsed.segments.slice(root.length);
  const absolutePath = path.resolve(input.mount.workspaceRoot, ...relativeSegments);
  if (!isPathInsideRoot(input.mount.workspaceRoot, absolutePath)) {
    return createPathFailure('outside_root', '虚拟路径越出工作区根目录');
  }
  return {
    ok: true,
    virtualPath: joinVirtualSegments(root, relativeSegments),
    relativePath: relativeSegments.join('/'),
    absolutePath,
  };
}
