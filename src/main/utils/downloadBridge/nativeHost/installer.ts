import fs from 'node:fs';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import {
  DOWNLOAD_BRIDGE_HOST,
  NATIVE_HOST_NAME,
  NATIVE_HOST_PROTOCOL_VERSION,
} from '../constants';
import {
  NATIVE_HOST_BROWSERS,
  NATIVE_HOST_CONFIG_FILENAME,
  NATIVE_HOST_CORE_FILENAME,
  NATIVE_HOST_LAUNCHER_FILENAME,
} from './constants';
import {
  buildAllowedOrigins,
  buildNativeHostManifest,
  normalizeNativeHostIds,
} from './manifest';
import {
  buildNativeHostLauncher,
  NATIVE_HOST_BRIDGE_PORTS,
  resolveInstalledNativeHostScriptPath,
  resolveNativeHostInstallDirectory,
  resolveNativeHostLauncherPath,
  resolveNativeHostManifestPath,
  resolveNativeHostNodeRuntime,
  resolveNativeHostResourceDirectory,
  resolveNativeHostScriptPath,
  resolveNativeHostTemplatePath,
  type NativeHostPathOptions,
} from './paths';
import {
  deleteNativeHostRegistryPath,
  writeNativeHostRegistryPath,
} from './registry';
import type {
  NativeHostBrowser,
  NativeHostConfig,
  NativeHostExtensionIds,
  NativeHostInstallResult,
  NativeHostUninstallResult,
} from './types';

/** 安装参数 */
export interface NativeHostInstallInput {
  /** 各浏览器扩展标识 */
  extensionIds: Partial<NativeHostExtensionIds>;
  /** 需要安装的浏览器 */
  browsers?: NativeHostBrowser[];
}

/** 判断文件是否存在 */
const fileExists = (target: string): boolean => {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
};

/**
 * 创建原生主机配置文件
 * @param ids 扩展标识
 * @returns 配置对象
 */
const buildConfig = (ids: NativeHostExtensionIds): NativeHostConfig => ({
  hostName: NATIVE_HOST_NAME,
  protocolVersion: NATIVE_HOST_PROTOCOL_VERSION,
  allowedOrigins: buildAllowedOrigins([...ids.chrome, ...ids.edge]),
  allowedExtensions: ids.firefox,
  bridgePorts: [...NATIVE_HOST_BRIDGE_PORTS],
  bridgeHost: DOWNLOAD_BRIDGE_HOST,
});

/**
 * 写入文本文件
 * @param filePath 文件路径
 * @param content 内容
 */
const writeTextFile = async (filePath: string, content: string): Promise<void> => {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, content, 'utf8');
};

/**
 * 安装原生消息主机
 * @param input 安装参数
 * @param options 路径参数
 * @returns 安装结果
 */
export const installNativeHost = async (
  input: NativeHostInstallInput,
  options: NativeHostPathOptions = {},
): Promise<NativeHostInstallResult> => {
  if (process.platform !== 'win32') {
    return { ok: false, installed: [], reason: 'unsupported-platform' };
  }
  const ids = normalizeNativeHostIds(input.extensionIds);
  const selected = input.browsers?.length
    ? input.browsers
    : NATIVE_HOST_BROWSERS.filter((browser) => ids[browser].length > 0);
  if (selected.length === 0) {
    return { ok: false, installed: [], reason: 'missing-extension-id' };
  }
  const scriptPath = resolveNativeHostScriptPath(options);
  if (!fileExists(scriptPath)) {
    return { ok: false, installed: [], reason: 'missing-host-script' };
  }
  const installDirectory = resolveNativeHostInstallDirectory(options);
  await fsp.mkdir(installDirectory, { recursive: true });
  const resourceDirectory = resolveNativeHostResourceDirectory(options);
  const installedScript = resolveInstalledNativeHostScriptPath(options);
  await fsp.copyFile(scriptPath, installedScript);
  await fsp.copyFile(
    path.join(resourceDirectory, NATIVE_HOST_CORE_FILENAME),
    path.join(installDirectory, NATIVE_HOST_CORE_FILENAME),
  );
  const runtime = resolveNativeHostNodeRuntime(options);
  await writeTextFile(
    path.join(installDirectory, NATIVE_HOST_LAUNCHER_FILENAME),
    buildNativeHostLauncher(runtime, installedScript),
  );
  await writeTextFile(
    path.join(installDirectory, NATIVE_HOST_CONFIG_FILENAME),
    `${JSON.stringify(buildConfig(ids), null, 2)}\n`,
  );
  const installed: NativeHostBrowser[] = [];
  for (const browser of selected) {
    if (ids[browser].length === 0) {
      continue;
    }
    const templatePath = resolveNativeHostTemplatePath(browser, options);
    const manifest = buildNativeHostManifest(
      {
        browser,
        launcherPath: resolveNativeHostLauncherPath(options),
        extensionIds: ids[browser],
      },
      templatePath,
    );
    const manifestPath = resolveNativeHostManifestPath(browser, options);
    await writeTextFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    if (await writeNativeHostRegistryPath(browser, manifestPath)) {
      installed.push(browser);
    }
  }
  return {
    ok: installed.length > 0,
    installed,
    reason: installed.length > 0 ? undefined : 'registry-write-failed',
  };
};

/**
 * 卸载原生消息主机
 * @param browsers 浏览器列表
 * @param options 路径参数
 * @returns 卸载结果
 */
export const uninstallNativeHost = async (
  browsers: NativeHostBrowser[],
  options: NativeHostPathOptions = {},
): Promise<NativeHostUninstallResult> => {
  const removed: NativeHostBrowser[] = [];
  for (const browser of browsers) {
    const deleted = await deleteNativeHostRegistryPath(browser);
    const manifestPath = resolveNativeHostManifestPath(browser, options);
    if (fileExists(manifestPath)) {
      await fsp.rm(manifestPath, { force: true });
    }
    if (deleted) {
      removed.push(browser);
    }
  }
  return { ok: true, removed };
};
