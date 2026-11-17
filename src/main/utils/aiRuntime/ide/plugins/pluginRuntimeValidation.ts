/**
 * pluginRuntimeValidation — 插件激活前的清单与完整性校验
 *
 * 口径：
 * - 自有格式清单严格校验，双生态清单保持宽松兼容；
 * - 清单校验通过后再按锁定摘要校验，避免篡改插件被激活；
 * - 显式热重载允许清单/资源更新，按当前目录内容刷新摘要基线。
 */
import path from 'node:path';

import {
  computePluginDigestSync,
  verifyInstalledPluginIntegrity,
} from './pluginIntegrityCore';
import {
  isLegacyYunaManifestPath,
  readJsonFile,
  readYunaPluginInstallMetaSync,
  resolvePluginManifestPathSync,
  writeJsonAtomic,
  YUNA_PLUGIN_META_FILE,
} from './pluginFs';
import { validatePluginManifest } from './pluginCatalog';

/**
 * 校验插件清单与完整性锁定。
 * @param installDir 安装目录
 */
export function assertPluginManifestValid(installDir: string): void {
  const manifestPath = resolvePluginManifestPathSync(installDir);
  if (!manifestPath || !isLegacyYunaManifestPath(manifestPath)) {
    return;
  }
  const result = validatePluginManifest(readJsonFile<unknown>(manifestPath));
  if (!result.ok) {
    throw new Error(`invalid-manifest: ${result.errors.join('; ')}`);
  }
  const installMeta = readYunaPluginInstallMetaSync(installDir);
  if (!verifyInstalledPluginIntegrity(installDir, installMeta?.digest)) {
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
  writeJsonAtomic(path.join(installDir, YUNA_PLUGIN_META_FILE), {
    ...meta,
    digest: computePluginDigestSync(installDir),
  });
}
