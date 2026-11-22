/**
 * OVNFS 工作区服务测试夹具
 *
 * 提供真实临时目录、文件写入、目录链接与已挂载服务构建。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { normalizeOvnfsPolicy, type OvnfsPolicyInput } from '../../ovnfsPolicyCore';
import type { OvnfsWorkspaceService } from '../../ovnfsWorkspaceServiceTypes';
import { createOvnfsWorkspaceService } from '../../ovnfsWorkspaceServiceCore';

/** 已构建的测试工作区 */
export interface OvnfsTestWorkspace {
  /** 真实工作区根 */
  root: string;
  /** 已挂载服务 */
  service: OvnfsWorkspaceService;
}

/** 创建真实临时目录 */
export async function createWorkspace(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** 删除真实临时目录 */
export async function removeWorkspace(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true });
}

/** 写入文件并自动创建父目录 */
export async function writeWorkspaceFile(root: string, relativePath: string, content: string): Promise<void> {
  const target = path.join(root, relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

/** 创建目录链接，Windows 使用 junction 以避开权限要求；失败时返回 false */
export async function createDirectoryLink(target: string, linkPath: string): Promise<boolean> {
  try {
    await fs.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EACCES' || code === 'ENOSYS') return false;
    throw error;
  }
}

/** 构建启用 OVNFS 的策略 */
export function enabledPolicy(root: string, overrides: OvnfsPolicyInput = {}) {
  return normalizeOvnfsPolicy({ enabled: true, allowedRoots: [root], ...overrides });
}

/** 挂载工作区并返回服务 */
export function mountWorkspace(root: string, overrides: OvnfsPolicyInput = {}): OvnfsTestWorkspace {
  const service = createOvnfsWorkspaceService();
  const mounted = service.mount({
    mountId: 'test-mount',
    workspaceRoot: root,
    virtualRoot: '/workspace',
    policy: enabledPolicy(root, overrides),
  });
  expect(mounted.ok).toBe(true);
  return { root, service };
}
