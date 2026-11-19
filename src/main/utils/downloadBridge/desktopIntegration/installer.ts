import { detectAppImageRuntime } from '../../appImage';
import { getNativeHostStatus, uninstallNativeHost } from '../nativeHost';
import {
  DESKTOP_LINUX_PACKAGE_WARNING,
  DESKTOP_PROTOCOL_SCHEMES,
  DESKTOP_UNSUPPORTED_WARNING,
} from './constants';
import {
  buildDesktopEntryContent,
  isManagedDesktopEntry,
} from './desktopEntry';
import { createDesktopIntegrationIo } from './io';
import {
  installDesktopNativeHost,
  resolveNativeHostBrowsers,
  rollbackNativeHost,
} from './nativeHostBridge';
import {
  resolveDesktopExecPath,
  resolveDesktopIntegrationPaths,
  resolveDesktopIconSourcePath,
} from './paths';
import { readDesktopIntegrationState } from './state';
import {
  applyManagedFiles,
  createSnapshot,
  hasForeignFile,
  readDesktopContent,
  restoreSnapshots,
} from './transaction';
import type {
  DesktopIntegrationInstallInput,
  DesktopIntegrationInstallResult,
  DesktopIntegrationUninstallResult,
  DesktopIntegrationOptions,
} from './types';

/**
 * 安装 Linux 桌面集成与原生消息主机
 * @param input 安装参数
 * @param options 路径参数
 * @returns 安装结果
 */
export const installDesktopIntegration = async (
  input: DesktopIntegrationInstallInput = {},
  options: DesktopIntegrationOptions = {},
): Promise<DesktopIntegrationInstallResult> => {
  const platform = options.platform ?? process.platform;
  const fail = (reason: string): DesktopIntegrationInstallResult => ({
    ok: false,
    desktopEntry: false,
    icon: false,
    protocols: [],
    warnings: [],
    reason,
  });
  if (platform !== 'linux') {
    return {
      ...fail('unsupported-platform'),
      warnings: [DESKTOP_UNSUPPORTED_WARNING],
    };
  }
  const runtime = detectAppImageRuntime({
    platform,
    env: options.env ?? process.env,
    execPath: options.execPath,
  });
  const execPath = resolveDesktopExecPath(options, runtime.appImagePath);
  if (!execPath) {
    return fail('missing-exec-path');
  }
  const iconSource = resolveDesktopIconSourcePath(options);
  if (!iconSource) {
    return fail('icon-source-missing');
  }
  const paths = resolveDesktopIntegrationPaths(options);
  const io = createDesktopIntegrationIo(options.io);
  const state = await readDesktopIntegrationState(io, paths.statePath);
  const desktopContent = await readDesktopContent(io, paths.desktopEntryPath);
  const desktopManaged =
    state.files.includes(paths.desktopEntryPath) ||
    isManagedDesktopEntry(desktopContent);
  if (
    hasForeignFile(io, state.files, paths.desktopEntryPath, desktopManaged)
  ) {
    return fail('foreign-desktop-entry');
  }
  if (hasForeignFile(io, state.files, paths.iconPath, false)) {
    return fail('foreign-icon');
  }
  let iconData: Buffer;
  try {
    iconData = await io.readFile(iconSource);
  } catch {
    return fail('icon-read-failed');
  }
  let snapshots: Awaited<ReturnType<typeof applyManagedFiles>>;
  try {
    snapshots = await applyManagedFiles({
      io,
      statePath: paths.statePath,
      stateFiles: state.files,
      entries: [
        {
          path: paths.desktopEntryPath,
          data: buildDesktopEntryContent({ execPath, iconPath: paths.iconPath }),
        },
        { path: paths.iconPath, data: iconData },
      ],
    });
  } catch {
    return fail('write-failed');
  }
  const browsers = resolveNativeHostBrowsers(input);
  let nativeHost: DesktopIntegrationInstallResult['nativeHost'];
  if (browsers.length > 0) {
    const before = await (options.getNativeHostStatus ?? getNativeHostStatus)(
      options,
    ).catch(() => null);
    try {
      nativeHost = await installDesktopNativeHost(input, browsers, options);
    } catch {
      nativeHost = { ok: false, installed: [], reason: 'native-host-failed' };
    }
    if (!nativeHost.ok) {
      await rollbackNativeHost(options, browsers, before);
      await restoreSnapshots(io, snapshots);
      return {
        ...fail('native-host-failed'),
        nativeHost,
        warnings: nativeHost.warnings ?? [],
      };
    }
  }
  return {
    ok: true,
    desktopEntry: true,
    icon: true,
    protocols: [...DESKTOP_PROTOCOL_SCHEMES],
    nativeHost,
    warnings: runtime.isAppImage ? [] : [DESKTOP_LINUX_PACKAGE_WARNING],
  };
};

/**
 * 卸载 Linux 桌面集成与原生消息主机
 * @param options 路径参数
 * @returns 卸载结果
 */
export const uninstallDesktopIntegration = async (
  options: DesktopIntegrationOptions = {},
): Promise<DesktopIntegrationUninstallResult> => {
  const platform = options.platform ?? process.platform;
  if (platform !== 'linux') {
    return {
      ok: false,
      removedDesktopEntry: false,
      removedIcon: false,
      removedNativeHost: false,
      cleaned: false,
      reason: 'unsupported-platform',
    };
  }
  const paths = resolveDesktopIntegrationPaths(options);
  const io = createDesktopIntegrationIo(options.io);
  const state = await readDesktopIntegrationState(io, paths.statePath);
  const desktopContent = await readDesktopContent(io, paths.desktopEntryPath);
  const removeDesktop =
    io.exists(paths.desktopEntryPath) &&
    (state.files.includes(paths.desktopEntryPath) ||
      isManagedDesktopEntry(desktopContent));
  const removeIcon = io.exists(paths.iconPath) && state.files.includes(paths.iconPath);
  let removedNativeHost = false;
  try {
    const status = await (options.getNativeHostStatus ?? getNativeHostStatus)(
      options,
    );
    const browsers = status.browsers
      .filter((item) => item.registered)
      .map((item) => item.browser);
    if (browsers.length > 0) {
      removedNativeHost = (await uninstallNativeHost(browsers, options)).ok;
    }
  } catch {
    return {
      ok: false,
      removedDesktopEntry: false,
      removedIcon: false,
      removedNativeHost: false,
      cleaned: false,
      reason: 'native-host-failed',
    };
  }
  const targets = [
    ...(removeDesktop ? [paths.desktopEntryPath] : []),
    ...(removeIcon ? [paths.iconPath] : []),
  ];
  const snapshots = [];
  for (const target of targets) {
    snapshots.push(await createSnapshot(io, target));
  }
  try {
    for (const target of targets) {
      await io.remove(target);
    }
  } catch {
    await restoreSnapshots(io, snapshots);
    return {
      ok: false,
      removedDesktopEntry: false,
      removedIcon: false,
      removedNativeHost,
      cleaned: false,
      reason: 'remove-failed',
    };
  }
  let cleaned = false;
  if (io.exists(paths.statePath)) {
    try {
      await io.remove(paths.statePath);
      cleaned = true;
    } catch {
      // info 状态文件清理失败不影响已移除的桌面文件
    }
  }
  return {
    ok: true,
    removedDesktopEntry: removeDesktop,
    removedIcon: removeIcon,
    removedNativeHost,
    cleaned,
  };
};
