// info Browser Relay v2 操作入口：安装 side panel 扩展、安装原生消息主机与回滚
// info 所有操作都以当前 userData 为根，失败原因原样返回给调用方

import path from 'node:path';

import { app } from 'electron';

import { BROWSER_RELAY_EXTENSION_DIR_NAME } from '../../../../../../shared/ide/browserRelay';
import {
  installV2Extension,
  readInstalledV2Extension,
  resolveV2ExtensionPaths,
  rollbackV2Extension,
  type InstallV2ExtensionResult,
  type RollbackV2ExtensionResult,
} from './install';
import {
  installRelayNativeHost,
  resolveRelayDiscoveryPath,
  rollbackRelayNativeHost,
  uninstallRelayNativeHost,
  unpackedExtensionId,
  upgradeRelayNativeHost,
  type InstallRelayNativeHostResult,
  type RollbackRelayNativeHostResult,
} from './nativeHost';
import { resolveRelayNativeHostInstallDir, resolveRelaySharedDir } from './runtime';

/** 解析 v2 扩展源目录 */
export function resolveV2ExtensionSourceDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'browser-relay', 'extension')
    : path.join(process.cwd(), 'resources', 'browser-relay', 'extension');
}

/** 解析原生主机源目录 */
export function resolveV2NativeHostSourceDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'browser-relay', 'native-host')
    : path.join(process.cwd(), 'resources', 'browser-relay', 'native-host');
}

/** 旧 popup 扩展安装目录 */
export function resolveLegacyRelayExtensionDir(): string {
  return path.join(app.getPath('userData'), BROWSER_RELAY_EXTENSION_DIR_NAME);
}

/** 安装 v2 side panel 扩展（build 与应用构建标识共同盖章） */
export async function installV2BrowserRelayExtension(
  engineVersion: string,
  engineBuild?: string,
): Promise<InstallV2ExtensionResult> {
  const { targetDir, backupRoot } = resolveV2ExtensionPaths(app.getPath('userData'));
  return installV2Extension({
    sourceDir: resolveV2ExtensionSourceDir(),
    targetDir,
    engineVersion,
    ...(engineBuild ? { build: engineBuild } : {}),
    backupRoot,
  });
}

/** 回滚 v2 扩展到最近一次备份 */
export async function rollbackV2BrowserRelayExtension(): Promise<RollbackV2ExtensionResult> {
  const { targetDir, backupRoot } = resolveV2ExtensionPaths(app.getPath('userData'));
  return rollbackV2Extension({ targetDir, backupRoot });
}

/** 安装原生消息主机 */
export async function installV2BrowserRelayNativeHost(): Promise<InstallRelayNativeHostResult> {
  const userDataDir = app.getPath('userData');
  const { targetDir } = resolveV2ExtensionPaths(userDataDir);
  const installed = await readInstalledV2Extension(targetDir);
  if (!installed.installed) {
    return { ok: false, installed: [], reason: 'side-panel-not-installed' };
  }
  const extensionId = await unpackedExtensionId(targetDir);
  if (!extensionId) {
    return { ok: false, installed: [], reason: 'extension-id-unavailable' };
  }
  const installDir = resolveRelayNativeHostInstallDir(userDataDir);
  const shared = {
    chromiumExtensionIds: [extensionId],
    sourceDir: resolveV2NativeHostSourceDir(),
    installDir,
  };
  const upgrade = await upgradeRelayNativeHost(shared);
  if (upgrade.ok) {
    return {
      ok: true,
      installed: upgrade.upgraded,
      ...(upgrade.launcherKind ? { launcherKind: upgrade.launcherKind } : {}),
      ...(upgrade.warnings ? { warnings: upgrade.warnings } : {}),
    };
  }
  if (upgrade.reason !== 'not-installed') {
    return { ok: false, installed: [], reason: upgrade.reason };
  }
  return installRelayNativeHost(shared);
}

/** 回滚原生消息主机到最近一次备份 */
export async function rollbackV2BrowserRelayNativeHost(): Promise<RollbackRelayNativeHostResult> {
  return rollbackRelayNativeHost({
    installDir: resolveRelayNativeHostInstallDir(app.getPath('userData')),
  });
}

/** 卸载原生消息主机 */
export async function uninstallV2BrowserRelayNativeHost(): Promise<{
  ok: boolean;
  removed: string[];
}> {
  const result = await uninstallRelayNativeHost({
    installDir: resolveRelayNativeHostInstallDir(app.getPath('userData')),
  });
  return { ok: result.ok, removed: result.removed };
}

/** 读取 relay 发现文件路径（供界面提示） */
export function resolveV2RelayDiscoveryPath(): string {
  return resolveRelayDiscoveryPath(resolveRelaySharedDir());
}
