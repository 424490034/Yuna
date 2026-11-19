/**
 * OVNFS 虚拟路径核心入口
 *
 * 职责：在归一映射之上完成真实路径与符号链接校验，
 * 并统一导出路径类型与映射函数，保持既有调用入口不变。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  createPathFailure,
  isPathInsideRoot,
  toWorkspaceRelative,
} from './ovnfsPathNormalize';
import type { OvnfsPathResult, OvnfsVirtualMount } from './ovnfsPathTypes';

export type {
  OvnfsPathErrorCode,
  OvnfsPathFailure,
  OvnfsPathOk,
  OvnfsPathResult,
  OvnfsVirtualMount,
} from './ovnfsPathTypes';
export {
  createVirtualMount,
  isPathInsideRoot,
  toVirtualPath,
  toWorkspaceRelative,
} from './ovnfsPathNormalize';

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
    return createPathFailure('workspace_missing', '工作区根目录不可访问');
  }
  const realTarget = await resolveRealTarget(mapped.absolutePath);
  if (!isPathInsideRoot(realRoot, realTarget)) {
    return createPathFailure('symlink_escape', '解析后的真实路径越出工作区根目录');
  }
  return mapped;
}
