/**
 * pluginRuntimeValidation — 插件激活前的清单与完整性校验
 *
 * 口径：
 * - 自有格式清单严格校验，双生态清单保持宽松兼容；
 * - 清单校验通过后再按锁定摘要校验，避免篡改插件被激活；
 * - 显式热重载允许清单/资源更新，按当前目录内容刷新摘要基线。
 */
import path from 'node:path';

import { computePluginDigestSync } from './pluginIntegrityCore';
import {
  readYunaPluginInstallMetaSync,
  writeJsonAtomic,
  YUNA_PLUGIN_META_FILE,
} from './pluginFs';
import { invalidatePluginDirSnapshot, readPluginDirSnapshotSync } from './pluginDirSnapshot';
import { validatePluginManifest } from './pluginCatalog';

/**
 * 校验插件清单与完整性锁定。
 * @param installDir 安装目录
 */
export function assertPluginManifestValid(installDir: string): void {
  const snapshot = readPluginDirSnapshotSync(installDir);
  if (!snapshot.manifestPath || !snapshot.isLegacyManifest) {
    return;
  }
  const result = validatePluginManifest(snapshot.rawManifest);
  if (!result.ok) {
    throw new Error(`invalid-manifest: ${result.errors.join('; ')}`);
  }
  if (!snapshot.integrityOk) {
    throw new Error('plugin-integrity-mismatch');
  }
}

/**
 * 显式热重载时刷新摘要锁定基线（无安装元数据时跳过）。
 * @param installDir 安装目录
 */
export function refreshInstalledPluginIntegrityLock(installDir: string): void {
  const meta = readYunaPluginInstallMetaSync(installDir);
  if (!meta) {
    return;
  }
  const nextDigest = computePluginDigestSync(installDir);
  // info 摘要未变化时不重复写元数据，避免触发目录监听产生无意义事件
  if (meta.digest === nextDigest) {
    return;
  }
  writeJsonAtomic(path.join(installDir, YUNA_PLUGIN_META_FILE), {
    ...meta,
    digest: nextDigest,
  });
  // info 摘要基线更新后失效目录快照，下一次读取按新元数据重新校验
  invalidatePluginDirSnapshot(installDir);
}
