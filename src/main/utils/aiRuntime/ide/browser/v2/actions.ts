// info Browser Relay v2 操作入口：安装 side panel 扩展、安装原生消息主机与回滚
// info 所有操作都以当前 userData 为根，失败原因原样返回给调用方

import { existsSync, readFileSync } from 'node:fs';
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
import {
  detectRelayNativeHostInstalled,
  resolveRelayNativeHostInstallDir,
  resolveRelaySharedDir,
} from './runtime';

/** 解析 v2 扩展源目录 */
export function resolveV2ExtensionSourceDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'browser-relay', 'extension')
    : path.join(process.cwd(), 'resources', 'browser-relay', 'extension');
}

/** 解析 Chromium 合并扩展源目录（构建期合成产物，缺失时回退 v2 源） */
export function resolveMergedChromiumExtensionSourceDir(): string {
  const mergedDir = app.isPackaged
    ? path.join(process.resourcesPath, 'browser-relay', 'extension-merged')
    : path.join(process.cwd(), 'build', 'browser-relay-extension-merged');
  return existsSync(path.join(mergedDir, 'manifest.json')) ? mergedDir : resolveV2ExtensionSourceDir();
}

/** 下载扩展源目录（含固定 key 的 extension-id.json） */
function resolveDownloadExtensionSourceDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'download-extension')
    : path.join(process.cwd(), 'resources', 'download-extension');
}

/** 读取合并扩展固定 Chromium 扩展 ID（来自下载扩展 extension-id.json） */
export function resolveMergedChromiumExtensionId(): string | undefined {
  try {
    const raw = JSON.parse(
      readFileSync(path.join(resolveDownloadExtensionSourceDir(), 'extension-id.json'), 'utf8'),
    ) as Record<string, unknown>;
    const chrome = raw.chrome;
    return typeof chrome === 'string' && /^[a-p]{32}$/.test(chrome) ? chrome : undefined;
  } catch {
    return undefined;
  }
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

/** 安装 Chromium 合并扩展（v2 侧边栏 + 下载接管，build 与应用构建标识共同盖章） */
export async function installV2BrowserRelayExtension(
  engineVersion: string,
  engineBuild?: string,
): Promise<InstallV2ExtensionResult> {
  const { targetDir, backupRoot } = resolveV2ExtensionPaths(app.getPath('userData'));
  const result = await installV2Extension({
    sourceDir: resolveMergedChromiumExtensionSourceDir(),
    targetDir,
    engineVersion,
    ...(engineBuild ? { build: engineBuild } : {}),
    backupRoot,
  });
  if (!result.ok) {
    return result;
  }
  // info 扩展必须配套原生消息主机才能接入 relay；安装扩展后自动补装/注册，避免扩展绿色但中继始终未连接
  const nativeHost = await installV2BrowserRelayNativeHost();
  if (!nativeHost.ok) {
    return {
      ...result,
      ok: false,
      error: `原生消息主机安装失败：${nativeHost.reason ?? 'unknown'}`,
    };
  }
  return result;
}

/**
 * 确保 v2 扩展配套的原生消息主机已安装并注册：扩展已装但主机缺失时自动补装。
 * info 用于启动自愈，修复历史安装只装了扩展、未注册原生主机导致中继始终未连接的问题。
 */
export async function ensureV2BrowserRelayNativeHost(): Promise<{
  ok: boolean;
  repaired: boolean;
  reason?: string;
}> {
  const userDataDir = app.getPath('userData');
  const { targetDir } = resolveV2ExtensionPaths(userDataDir);
  const installed = await readInstalledV2Extension(targetDir);
  if (!installed.installed) {
    return { ok: false, repaired: false, reason: 'side-panel-not-installed' };
  }
  if (await detectRelayNativeHostInstalled({ userDataDir })) {
    return { ok: true, repaired: false };
  }
  const result = await installV2BrowserRelayNativeHost();
  return result.ok
    ? { ok: true, repaired: true }
    : { ok: false, repaired: false, reason: result.reason ?? 'native-host-install-failed' };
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
  // info 合并扩展带固定 key，扩展 ID 与加载路径无关；优先用固定 ID 注册原生主机
  const extensionId =
    resolveMergedChromiumExtensionId() ?? (await unpackedExtensionId(targetDir));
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
