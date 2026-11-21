/**
 * OVNFS 宿主门面工作树文件操作
 *
 * 职责：在 worktree 后端上复用现有虚拟路径映射与有界遍历，
 * 提供与 OVNFS 服务一致形状的列表、读取与写入结果。
 */
import type { Stats } from 'node:fs';
import fs from 'node:fs/promises';
import {
  resolveWorkspaceVirtualPath,
  toVirtualPath,
  type OvnfsVirtualMount,
} from './ovnfsPathCore';
import { createWorkspaceFailure } from './ovnfsWorkspaceServiceAccess';
import type { OvnfsTaskWorkspaceHandle, OvnfsTaskWorkspaceListOptions } from './ovnfsTaskWorkspaceTypes';
import type {
  OvnfsWorkspaceFailure,
  OvnfsWorkspaceListOutcome,
  OvnfsWorkspaceReadOutcome,
  OvnfsWorkspaceResolved,
  OvnfsWorkspaceWriteOutcome,
} from './ovnfsWorkspaceServiceTypes';
import { walkOvnfsWorkspace } from './ovnfsWorkspaceWalkCore';

/** 工作树列表请求 */
export interface OvnfsWorktreeListRequest extends OvnfsTaskWorkspaceListOptions {
  /** 工作区相对路径，缺省为工作区根 */
  relativePath?: string;
}

/** 工作树文件读取请求 */
export interface OvnfsWorktreeReadRequest {
  /** 工作区相对路径 */
  relativePath: string;
}

/** 工作树文件写入请求 */
export interface OvnfsWorktreeWriteRequest {
  /** 工作区相对路径 */
  relativePath: string;
  /** 待写入文本 */
  content: string;
}

/** 目标统计结果 */
type WorktreeStatOutcome =
  | { ok: true; stat: Stats }
  | { ok: false; failure: OvnfsWorkspaceFailure };

/**
 * 构建工作树虚拟挂载定义
 *
 * @param handle 工作区句柄
 * @returns 虚拟挂载定义
 */
function toWorktreeMount(handle: OvnfsTaskWorkspaceHandle): OvnfsVirtualMount {
  return {
    workspaceRoot: handle.workspaceRoot,
    virtualRoot: handle.virtualRoot ?? '/workspace',
  };
}

/**
 * 解析工作树目标路径并完成词法与真实路径校验
 *
 * @param handle 工作区句柄
 * @param relativePath 工作区相对路径
 * @returns 解析结果或明确失败
 */
async function resolveWorktreeTarget(
  handle: OvnfsTaskWorkspaceHandle,
  relativePath: string,
): Promise<OvnfsWorkspaceResolved | OvnfsWorkspaceFailure> {
  // 工作树虚拟挂载定义
  const mount = toWorktreeMount(handle);
  // 词法映射结果
  const mapped = toVirtualPath({ mount, relativePath });
  if (!mapped.ok) {
    return createWorkspaceFailure(mapped.code, mapped.reason, mapped.code);
  }
  // 真实路径校验结果
  const resolved = await resolveWorkspaceVirtualPath({ mount, virtualPath: mapped.virtualPath });
  if (!resolved.ok) {
    return createWorkspaceFailure(resolved.code, resolved.reason, resolved.code);
  }
  return resolved;
}

/**
 * 读取目标路径统计信息
 *
 * @param absolutePath 真实绝对路径
 * @returns 统计结果或明确失败
 */
async function statWorktreeTarget(absolutePath: string): Promise<WorktreeStatOutcome> {
  try {
    return { ok: true, stat: await fs.stat(absolutePath) };
  } catch (error) {
    // 节点错误码
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, failure: createWorkspaceFailure('not_found', '目标路径不存在') };
    }
    return { ok: false, failure: createWorkspaceFailure('io_error', '无法读取目标路径状态') };
  }
}

/**
 * 有界列出工作树目录
 *
 * @param input.handle 工作区句柄
 * @param input.request 列表请求
 * @returns 列表结果或失败
 */
export async function listWorktreeWorkspace(input: {
  handle: OvnfsTaskWorkspaceHandle;
  request: OvnfsWorktreeListRequest;
}): Promise<OvnfsWorkspaceListOutcome> {
  // 目标解析结果
  const target = await resolveWorktreeTarget(input.handle, input.request.relativePath ?? '');
  if (!target.ok) return target;
  // 目标统计结果
  const statOutcome = await statWorktreeTarget(target.absolutePath);
  if (!statOutcome.ok) return statOutcome.failure;
  if (!statOutcome.stat.isDirectory()) {
    return createWorkspaceFailure('not_a_directory', '目标路径不是目录');
  }
  try {
    // 有界遍历结果
    const walk = await walkOvnfsWorkspace({
      root: target.absolutePath,
      ignore: input.request.ignore,
      maxDepth: input.request.maxDepth,
      maxEntries: input.request.maxEntries,
      maxBytes: input.request.maxBytes,
      includeHidden: input.request.includeHidden,
      followSymlinks: input.request.followSymlinks,
    });
    // 相对路径前缀
    const prefix = target.relativePath ? `${target.relativePath}/` : '';
    return {
      ok: true,
      virtualPath: target.virtualPath,
      relativePath: target.relativePath,
      absolutePath: target.absolutePath,
      entries: walk.entries.map((entry) => ({
        ...entry,
        relativePath: `${prefix}${entry.relativePath}`,
      })),
      truncated: walk.truncated,
      ...(walk.truncatedBy === undefined ? {} : { truncatedBy: walk.truncatedBy }),
      totalBytes: walk.totalBytes,
      skipped: walk.skipped,
    };
  } catch {
    return createWorkspaceFailure('io_error', '目录遍历失败');
  }
}

/**
 * 读取工作树文本文件
 *
 * @param input.handle 工作区句柄
 * @param input.request 读取请求
 * @returns 读取结果或失败
 */
export async function readWorktreeText(input: {
  handle: OvnfsTaskWorkspaceHandle;
  request: OvnfsWorktreeReadRequest;
}): Promise<OvnfsWorkspaceReadOutcome> {
  // 目标解析结果
  const target = await resolveWorktreeTarget(input.handle, input.request.relativePath);
  if (!target.ok) return target;
  // 目标统计结果
  const statOutcome = await statWorktreeTarget(target.absolutePath);
  if (!statOutcome.ok) return statOutcome.failure;
  if (!statOutcome.stat.isFile()) {
    return createWorkspaceFailure('not_a_file', '目标路径不是普通文件');
  }
  try {
    // 文件内容缓冲
    const buffer = await fs.readFile(target.absolutePath);
    return {
      ok: true,
      virtualPath: target.virtualPath,
      relativePath: target.relativePath,
      absolutePath: target.absolutePath,
      text: buffer.toString('utf8'),
      sizeBytes: buffer.byteLength,
    };
  } catch {
    return createWorkspaceFailure('io_error', '文件读取失败');
  }
}

/**
 * 写入工作树文本文件
 *
 * @param input.handle 工作区句柄
 * @param input.request 写入请求
 * @returns 写入结果或失败
 */
export async function writeWorktreeText(input: {
  handle: OvnfsTaskWorkspaceHandle;
  request: OvnfsWorktreeWriteRequest;
}): Promise<OvnfsWorkspaceWriteOutcome> {
  // 目标解析结果
  const target = await resolveWorktreeTarget(input.handle, input.request.relativePath);
  if (!target.ok) return target;
  // 待写入字节数
  const sizeBytes = Buffer.byteLength(input.request.content, 'utf8');
  try {
    await fs.writeFile(target.absolutePath, input.request.content, 'utf8');
    return {
      ok: true,
      virtualPath: target.virtualPath,
      relativePath: target.relativePath,
      absolutePath: target.absolutePath,
      sizeBytes,
    };
  } catch {
    return createWorkspaceFailure('io_error', '文件写入失败');
  }
}
