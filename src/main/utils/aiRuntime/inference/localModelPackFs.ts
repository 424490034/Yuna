// info 本地模型整合包挂载工具
// info 以目录链接接管资源；已有真实目录先备份，清除时恢复，不删除用户文件

import fs from 'node:fs';
import path from 'node:path';

import { removeDirLink } from './externalModelFs';

/** 挂载记录类型 */
export type PackMountKind = 'dir' | 'embedding';

/** 挂载记录 */
export interface PackMountRecord {
  /** 挂载类型 */
  kind: PackMountKind;
  /** 链接落点 */
  linkPath: string;
  /** 整合包目标目录 */
  target: string;
  /** 原有真实目录备份路径 */
  backupPath?: string;
  /** 原有链接目标 */
  previousLinkTarget?: string;
  /** Embedding 子链接 */
  children?: string[];
}

/** 检查路径是否存在 */
export function packPathExists(target: string): boolean {
  try {
    fs.lstatSync(target);
    return true;
  } catch {
    return false;
  }
}

/** 生成不冲突的备份路径 */
function createBackupPath(target: string): string {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  return `${target}.pack-backup-${suffix}`;
}

/** 备份已有链接或真实目录 */
async function backupExisting(
  linkPath: string,
): Promise<{ backupPath?: string; previousLinkTarget?: string }> {
  let stat: fs.Stats;
  try {
    stat = await fs.promises.lstat(linkPath);
  } catch {
    return {};
  }
  if (stat.isSymbolicLink()) {
    const previousLinkTarget = await fs.promises.readlink(linkPath);
    await removeDirLink(linkPath);
    return { previousLinkTarget };
  }
  const backupPath = createBackupPath(linkPath);
  await fs.promises.rename(linkPath, backupPath);
  return { backupPath };
}

/** 创建目录链接 */
async function createLink(linkPath: string, target: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(linkPath), { recursive: true });
  await fs.promises.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

/** 恢复备份或旧链接 */
async function restoreExisting(record: PackMountRecord): Promise<void> {
  if (record.backupPath && packPathExists(record.backupPath)) {
    await fs.promises.rename(record.backupPath, record.linkPath);
    return;
  }
  if (record.previousLinkTarget) {
    await createLink(record.linkPath, record.previousLinkTarget);
  }
}

/** 挂载普通目录 */
export async function mountDirectory(linkPath: string, target: string): Promise<PackMountRecord> {
  if (path.resolve(linkPath) === path.resolve(target)) {
    return { kind: 'dir', linkPath, target };
  }
  if (packPathExists(linkPath)) {
    const stat = await fs.promises.lstat(linkPath);
    if (stat.isSymbolicLink()) {
      const current = await fs.promises.readlink(linkPath);
      if (path.resolve(current) === path.resolve(target)) {
        return { kind: 'dir', linkPath, target };
      }
    }
  }
  const backup = await backupExisting(linkPath);
  await fs.promises.mkdir(path.dirname(linkPath), { recursive: true });
  await createLink(linkPath, target);
  return { kind: 'dir', linkPath, target, ...backup };
}

/** 挂载 Embedding 仓库目录（同时接入 main/master 修订目录） */
export async function mountEmbeddingDirectory(
  linkPath: string,
  target: string,
): Promise<PackMountRecord> {
  const backup = await backupExisting(linkPath);
  await fs.promises.mkdir(linkPath, { recursive: true });
  const children = ['main', 'master'].map((revision) => path.join(linkPath, revision));
  for (const child of children) {
    await removeDirLink(child);
    await createLink(child, target);
  }
  const configSource = path.join(target, 'config.json');
  if (packPathExists(configSource)) {
    await fs.promises.copyFile(configSource, path.join(linkPath, 'config.json'));
  }
  return { kind: 'embedding', linkPath, target, children, ...backup };
}

/** 解除挂载并恢复原目录 */
export async function unmountRecord(record: PackMountRecord): Promise<void> {
  if (record.kind === 'embedding') {
    for (const child of record.children ?? []) {
      await removeDirLink(child);
    }
    if (packPathExists(record.linkPath)) {
      const stat = await fs.promises.lstat(record.linkPath);
      if (!stat.isSymbolicLink()) {
        await fs.promises.rm(record.linkPath, { recursive: true, force: true });
      }
    }
  } else {
    await removeDirLink(record.linkPath);
  }
  await restoreExisting(record);
}
