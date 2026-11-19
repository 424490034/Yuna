/**
 * OVNFS 工作区服务文件操作
 *
 * 职责：在服务访问校验之后执行真实目录列表与文件读写，
 * 并维持大小上限、目录判定与错误收敛。
 */
import type { Stats } from 'node:fs';
import fs from 'node:fs/promises';
import type { OvnfsMountRegistry } from './ovnfsMountCore';
import {
  createWorkspaceFailure,
  enforceWorkspacePolicy,
  resolveWorkspaceTarget,
} from './ovnfsWorkspaceServiceAccess';
import type {
  OvnfsWorkspaceFailure,
  OvnfsWorkspaceListInput,
  OvnfsWorkspaceListOutcome,
  OvnfsWorkspaceReadInput,
  OvnfsWorkspaceReadOutcome,
  OvnfsWorkspaceResolved,
  OvnfsWorkspaceWriteInput,
  OvnfsWorkspaceWriteOutcome,
} from './ovnfsWorkspaceServiceTypes';
import { walkOvnfsWorkspace } from './ovnfsWorkspaceWalkCore';

/** 目标统计结果 */
type OvnfsStatOutcome =
  | { ok: true; stat: Stats }
  | { ok: false; failure: OvnfsWorkspaceFailure };

/**
 * 读取目标路径统计信息
 *
 * @param absolutePath 真实绝对路径
 * @returns 统计结果或明确失败
 */
async function statTarget(absolutePath: string): Promise<OvnfsStatOutcome> {
  try {
    return { ok: true, stat: await fs.stat(absolutePath) };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, failure: createWorkspaceFailure('not_found', '目标路径不存在') };
    }
    return { ok: false, failure: createWorkspaceFailure('io_error', '无法读取目标路径状态') };
  }
}

/**
 * 把解析结果裁剪为对外路径字段
 *
 * @param resolved 解析结果
 * @returns 路径字段
 */
function pickPathFields(resolved: OvnfsWorkspaceResolved): Omit<OvnfsWorkspaceResolved, 'ok'> {
  return {
    virtualPath: resolved.virtualPath,
    relativePath: resolved.relativePath,
    absolutePath: resolved.absolutePath,
  };
}

/**
 * 有界列出目录
 *
 * @param input.registry 挂载注册表
 * @param input.request 列表请求
 * @returns 列表结果或失败
 */
export async function listWorkspace(input: {
  registry: OvnfsMountRegistry;
  request: OvnfsWorkspaceListInput;
}): Promise<OvnfsWorkspaceListOutcome> {
  const target = await resolveWorkspaceTarget({
    registry: input.registry,
    virtualPath: input.request.virtualPath,
  });
  if (!target.ok) return target.failure;
  const statOutcome = await statTarget(target.resolved.absolutePath);
  if (!statOutcome.ok) return statOutcome.failure;
  if (!statOutcome.stat.isDirectory()) {
    return createWorkspaceFailure('not_a_directory', '目标路径不是目录');
  }
  const denied = enforceWorkspacePolicy({
    context: target.context,
    resolved: target.resolved,
    access: 'read',
  });
  if (denied) return denied;
  try {
    const walk = await walkOvnfsWorkspace({
      root: target.resolved.absolutePath,
      ignore: input.request.ignore,
      maxDepth: input.request.maxDepth,
      maxEntries: input.request.maxEntries,
      maxBytes: input.request.maxBytes,
      includeHidden: input.request.includeHidden,
      followSymlinks: input.request.followSymlinks,
    });
    return {
      ok: true,
      ...pickPathFields(target.resolved),
      entries: walk.entries,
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
 * 读取文本文件
 *
 * @param input.registry 挂载注册表
 * @param input.request 读取请求
 * @returns 文本读取结果或失败
 */
export async function readWorkspaceText(input: {
  registry: OvnfsMountRegistry;
  request: OvnfsWorkspaceReadInput;
}): Promise<OvnfsWorkspaceReadOutcome> {
  const target = await resolveWorkspaceTarget({
    registry: input.registry,
    virtualPath: input.request.virtualPath,
  });
  if (!target.ok) return target.failure;
  const statOutcome = await statTarget(target.resolved.absolutePath);
  if (!statOutcome.ok) return statOutcome.failure;
  if (!statOutcome.stat.isFile()) {
    return createWorkspaceFailure('not_a_file', '目标路径不是普通文件');
  }
  const denied = enforceWorkspacePolicy({
    context: target.context,
    resolved: target.resolved,
    access: 'read',
    sizeBytes: statOutcome.stat.size,
  });
  if (denied) return denied;
  try {
    const buffer = await fs.readFile(target.resolved.absolutePath);
    return {
      ok: true,
      ...pickPathFields(target.resolved),
      text: buffer.toString('utf8'),
      sizeBytes: buffer.byteLength,
    };
  } catch {
    return createWorkspaceFailure('io_error', '文件读取失败');
  }
}

/**
 * 写入文本文件
 *
 * @param input.registry 挂载注册表
 * @param input.request 写入请求
 * @returns 写入结果或失败
 */
export async function writeWorkspaceText(input: {
  registry: OvnfsMountRegistry;
  request: OvnfsWorkspaceWriteInput;
}): Promise<OvnfsWorkspaceWriteOutcome> {
  const sizeBytes = Buffer.byteLength(input.request.content, 'utf8');
  const target = await resolveWorkspaceTarget({
    registry: input.registry,
    virtualPath: input.request.virtualPath,
  });
  if (!target.ok) return target.failure;
  const denied = enforceWorkspacePolicy({
    context: target.context,
    resolved: target.resolved,
    access: 'write',
    sizeBytes,
  });
  if (denied) return denied;
  try {
    await fs.writeFile(target.resolved.absolutePath, input.request.content, 'utf8');
    return { ok: true, ...pickPathFields(target.resolved), sizeBytes };
  } catch {
    return createWorkspaceFailure('io_error', '文件写入失败');
  }
}
