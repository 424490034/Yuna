/**
 * pluginRegistryReferenceCore — 卸载前跨项目 registry 引用判定（纯函数）
 *
 * 待删目录只有在没有任何 registry 仍引用时才允许物理删除。
 * registry 不可读时一律保留：泄漏一份缓存目录，代价低于破坏其他项目的插件安装。
 */
import path from 'node:path';

/** 单个 registry 引用快照（root 仅用于诊断；dirs 为已安装目录集合） */
export interface PluginRegistrySnapshot {
  /** registry 根（用户插件根或项目插件根） */
  root: string;
  /** 该 registry 引用的安装目录 */
  dirs: readonly string[];
  /** registry 是否不可读（不可读时保留全部待删目录） */
  unreadable: boolean;
}

/** 删除判定结果 */
export interface UninstallDeletionDecision {
  /** 是否允许物理删除 */
  delete: boolean;
  /** 保留原因（delete 为 false 时存在） */
  reason?: 'referenced-by-other-registry' | 'registry-unreadable';
}

/** 归一化安装目录（Windows 大小写不敏感） */
export function normalizeInstallDir(installDir: string): string {
  const resolved = path.resolve(installDir);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 汇总各 registry 引用的安装目录（归一化集合） */
export function collectReferencedInstallDirs(
  snapshots: readonly PluginRegistrySnapshot[],
): Set<string> {
  const referenced = new Set<string>();
  for (const snapshot of snapshots) {
    for (const dir of snapshot.dirs) {
      referenced.add(normalizeInstallDir(dir));
    }
  }
  return referenced;
}

/**
 * 判定待删安装目录是否可物理删除。
 * @param input 待删目录与各 registry 快照（调用方应已剔除本域记录）
 * @returns 删除判定（保留时给出原因）
 */
export function resolveUninstallDeletion(input: {
  installDir: string;
  snapshots: readonly PluginRegistrySnapshot[];
}): UninstallDeletionDecision {
  // info 任一 registry 不可读：保留全部待删目录
  if (input.snapshots.some((snapshot) => snapshot.unreadable)) {
    return { delete: false, reason: 'registry-unreadable' };
  }
  const target = normalizeInstallDir(input.installDir);
  const referenced = collectReferencedInstallDirs(input.snapshots);
  if (referenced.has(target)) {
    return { delete: false, reason: 'referenced-by-other-registry' };
  }
  return { delete: true };
}
