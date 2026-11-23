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
  NATIVE_HOST_LAUNCHER_CONFIG_FILENAME,
  NATIVE_HOST_LAUNCHER_FILENAMES,
  NATIVE_HOST_WINDOWS_CMD_WARNING,
} from './constants';
import {
  buildAllowedOrigins,
  buildNativeHostManifest,
  normalizeNativeHostIds,
} from './manifest';
import { readPackagedExtensionIdentity } from './identity';
import {
  buildNativeHostLauncher,
  buildNativeHostLauncherConfig,
  buildNativeHostShellLauncher,
  isNativeHostPlatformSupported,
  NATIVE_HOST_BRIDGE_PORTS,
  resolveBundledNativeHostLauncherCandidates,
  resolveInstalledNativeHostScriptPath,
  resolveNativeHostExeLauncherPath,
  resolveNativeHostInstallDirectory,
  resolveNativeHostManifestPath,
  resolveNativeHostNodeRuntime,
  resolveNativeHostPlatform,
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
  NativeHostExtensionIdentity,
  NativeHostExtensionIds,
  NativeHostInstallResult,
  NativeHostLauncherKind,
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
 * 读取安装校验使用的固定扩展标识
 * @param options 路径配置
 * @returns 固定标识，未配置或显式跳过时为 null
 */
const resolveExtensionIdentity = (
  options: NativeHostPathOptions,
): NativeHostExtensionIdentity | null =>
  options.extensionIdentity === undefined
    ? readPackagedExtensionIdentity(options)
    : options.extensionIdentity;

/**
 * 校验浏览器扩展标识是否与打包固定标识一致
 * @param browser 浏览器类型
 * @param extensionIds 浏览器扩展标识
 * @param identity 固定标识
 * @returns 是否一致
 */
const matchesFixedIdentity = (
  browser: NativeHostBrowser,
  extensionIds: string[],
  identity: NativeHostExtensionIdentity,
): boolean => {
  const expected =
    browser === 'firefox'
      ? identity.firefox
      : browser === 'edge'
        ? identity.edge
        : identity.chrome;
  return extensionIds.every((item) => item === expected);
};

/**
 * 校验所选浏览器的扩展标识
 * @param browsers 浏览器列表
 * @param ids 扩展标识映射
 * @param identity 固定标识
 * @returns 是否全部通过
 */
const validateFixedIdentity = (
  browsers: NativeHostBrowser[],
  ids: NativeHostExtensionIds,
  identity: NativeHostExtensionIdentity | null,
): boolean => {
  if (!identity) {
    return true;
  }
  return browsers.every((browser) =>
    matchesFixedIdentity(browser, ids[browser], identity),
  );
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
 * 读取路径存在检查
 * @param options 路径参数
 * @returns 存在检查函数
 */
const resolveExists = (
  options: NativeHostPathOptions,
): ((target: string) => boolean) => options.exists ?? fileExists;

/**
 * 解析安装时的启动器类型
 * Windows 优先使用可执行包装器，缺失时才回退到命令脚本
 * @param options 路径参数
 * @returns 启动器类型
 */
const resolveInstallLauncherKind = (
  options: NativeHostPathOptions,
): NativeHostLauncherKind => {
  if (resolveNativeHostPlatform(options) !== 'win32') {
    return 'sh';
  }
  const exists = resolveExists(options);
  if (exists(resolveNativeHostExeLauncherPath(options))) {
    return 'exe';
  }
  return resolveBundledNativeHostLauncherCandidates(options).some(exists)
    ? 'exe'
    : 'cmd';
};

/**
 * 准备 Windows 可执行启动器
 * @param options 路径参数
 * @param runtime Node 运行环境
 * @param installDirectory 安装目录
 * @returns 启动器路径
 */
const prepareWindowsExeLauncher = async (
  options: NativeHostPathOptions,
  runtime: ReturnType<typeof resolveNativeHostNodeRuntime>,
  installDirectory: string,
): Promise<string> => {
  const installedPath = resolveNativeHostExeLauncherPath(options);
  const exists = resolveExists(options);
  if (!exists(installedPath)) {
    const candidate = resolveBundledNativeHostLauncherCandidates(options).find(
      exists,
    );
    if (!candidate) {
      throw new Error('缺少 Windows 可执行启动器');
    }
    await fsp.mkdir(installDirectory, { recursive: true });
    await fsp.copyFile(candidate, installedPath);
  }
  await writeTextFile(
    path.join(installDirectory, NATIVE_HOST_LAUNCHER_CONFIG_FILENAME),
    buildNativeHostLauncherConfig(runtime),
  );
  return installedPath;
};

/**
 * 写入原生主机启动器
 * @param params 写入参数
 * @returns 启动器路径
 */
const writeLauncher = async ({
  kind,
  runtime,
  scriptPath,
  installDirectory,
  options,
}: {
  /** 启动器类型 */
  kind: NativeHostLauncherKind;
  /** Node 运行环境 */
  runtime: ReturnType<typeof resolveNativeHostNodeRuntime>;
  /** 主机脚本路径 */
  scriptPath: string;
  /** 安装目录 */
  installDirectory: string;
  /** 路径参数 */
  options: NativeHostPathOptions;
}): Promise<string> => {
  if (kind === 'exe') {
    return prepareWindowsExeLauncher(options, runtime, installDirectory);
  }
  const launcherPath = path.join(
    installDirectory,
    NATIVE_HOST_LAUNCHER_FILENAMES[kind],
  );
  const content =
    kind === 'sh'
      ? buildNativeHostShellLauncher(runtime, scriptPath)
      : buildNativeHostLauncher(runtime, scriptPath);
  await writeTextFile(launcherPath, content);
  if (kind === 'sh') {
    const chmod =
      options.permissions?.chmod ??
      ((target: string, mode: number) => fsp.chmod(target, mode));
    await chmod(launcherPath, 0o755);
  }
  return launcherPath;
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
  const platform = resolveNativeHostPlatform(options);
  if (!isNativeHostPlatformSupported(platform)) {
    return { ok: false, installed: [], reason: 'unsupported-platform' };
  }
  const ids = normalizeNativeHostIds(input.extensionIds);
  const selected = input.browsers?.length
    ? input.browsers
    : NATIVE_HOST_BROWSERS.filter((browser) => ids[browser].length > 0);
  if (selected.length === 0) {
    return { ok: false, installed: [], reason: 'missing-extension-id' };
  }
  const installable = selected.filter((browser) => ids[browser].length > 0);
  const identity = resolveExtensionIdentity(options);
  if (!validateFixedIdentity(installable, ids, identity)) {
    return { ok: false, installed: [], reason: 'extension-id-mismatch' };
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
  const launcherKind = resolveInstallLauncherKind(options);
  const launcherPath = await writeLauncher({
    kind: launcherKind,
    runtime,
    scriptPath: installedScript,
    installDirectory,
    options,
  });
  await writeTextFile(
    path.join(installDirectory, NATIVE_HOST_CONFIG_FILENAME),
    `${JSON.stringify(buildConfig(ids), null, 2)}\n`,
  );
  const writeRegistry =
    options.registry?.write ?? writeNativeHostRegistryPath;
  const installed: NativeHostBrowser[] = [];
  for (const browser of selected) {
    if (ids[browser].length === 0) {
      continue;
    }
    const templatePath = resolveNativeHostTemplatePath(browser, options);
    const manifest = buildNativeHostManifest(
      {
        browser,
        launcherPath,
        extensionIds: ids[browser],
      },
      templatePath,
    );
    const manifestPath = resolveNativeHostManifestPath(browser, options);
    await writeTextFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    if (platform === 'win32') {
      if (await writeRegistry(browser, manifestPath)) {
        installed.push(browser);
      }
      continue;
    }
    installed.push(browser);
  }
  const warnings =
    platform === 'win32' && launcherKind === 'cmd'
      ? [NATIVE_HOST_WINDOWS_CMD_WARNING]
      : [];
  return {
    ok: installed.length > 0,
    installed,
    launcherKind,
    reason: installed.length > 0 ? undefined : 'registry-write-failed',
    warnings,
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
  const platform = resolveNativeHostPlatform(options);
  const deleteRegistry =
    options.registry?.delete ?? deleteNativeHostRegistryPath;
  const removed: NativeHostBrowser[] = [];
  for (const browser of browsers) {
    const manifestPath = resolveNativeHostManifestPath(browser, options);
    const deleted =
      platform === 'win32' ? await deleteRegistry(browser) : true;
    if (fileExists(manifestPath)) {
      await fsp.rm(manifestPath, { force: true });
    }
    if (deleted) {
      removed.push(browser);
    }
  }
  const hasRemainingManifest = NATIVE_HOST_BROWSERS.some((browser) =>
    fileExists(resolveNativeHostManifestPath(browser, options)),
  );
  let cleaned = false;
  if (!hasRemainingManifest) {
    const installDirectory = resolveNativeHostInstallDirectory(options);
    if (fileExists(installDirectory)) {
      await fsp.rm(installDirectory, { recursive: true, force: true });
      cleaned = true;
    }
  }
  return { ok: true, removed, cleaned };
};
