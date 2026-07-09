import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { app } from 'electron';

/**
 * 获取 Electron userData 目录（可写）
 */
export function getUserDataDir(): string {
  const userDataDir = app.getPath('userData');
  return userDataDir;
}

/**
 * 获取临时目录
 */
export function getTempDir(): string {
  return os.tmpdir();
}

/**
 * 获取默认的本地媒体访问根目录列表
 * 参考 openclaw 的 buildMediaLocalRoots 实现
 */
export function getDefaultMediaLocalRoots(): string[] {
  const stateDir = getUserDataDir();
  const tempDir = getTempDir();
  const resolvedStateDir = path.resolve(stateDir);

  return [
    tempDir,
    path.join(resolvedStateDir, 'media'),
    path.join(resolvedStateDir, 'agents'),
    path.join(resolvedStateDir, 'workspace'),
    path.join(resolvedStateDir, 'sandboxes'),
  ];
}

/**
 * 解析并确保 OpenClaw 工具可写目录存在
 */
export async function ensureOpenClawWritableDir(params?: {
  /**
   * userData 下的子目录
   */
  subdir?: string;
}): Promise<string> {
  const root = getUserDataDir();
  const base = params?.subdir ? path.join(root, params.subdir) : root;
  await fs.mkdir(base, { recursive: true });
  return base;
}
