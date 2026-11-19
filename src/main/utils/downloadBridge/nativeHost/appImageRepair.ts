import { detectAppImageRuntime } from '../../appImage';
import { installNativeHost } from './installer';
import { resolveNativeHostPlatform, type NativeHostPathOptions } from './paths';
import { getNativeHostStatus } from './status';
import type {
  NativeHostBrowser,
  NativeHostInstallResult,
  NativeHostStatus,
} from './types';

/** AppImage 原生主机启动器重装结果 */
export interface RepairAppImageNativeHostResult {
  /** 是否成功 */
  ok: boolean;
  /** 是否已重写启动器 */
  repaired: boolean;
  /** 失败原因 */
  reason?: string;
  /** 错误信息 */
  error?: string;
  /** 重装结果 */
  install?: NativeHostInstallResult;
}

/** AppImage 原生主机启动器重装参数 */
export interface RepairAppImageNativeHostOptions {
  /** 路径参数 */
  pathOptions?: NativeHostPathOptions;
  /** 安装函数覆盖 */
  install?: typeof installNativeHost;
  /** 状态读取函数覆盖 */
  getStatus?: typeof getNativeHostStatus;
}

/**
 * 读取已登记的浏览器
 * @param status 原生主机状态
 * @returns 已登记浏览器
 */
const collectRegisteredBrowsers = (
  status: NativeHostStatus,
): NativeHostBrowser[] =>
  status.browsers
    .filter((item) => item.registered || item.manifestExists)
    .map((item) => item.browser);

/**
 * 重装 AppImage 原生主机启动器
 * 仅在 AppImage 运行时执行，使用现有扩展标识重写启动器
 * @param options 重装参数
 * @returns 重装结果
 */
export const repairAppImageNativeHostLauncher = async (
  options: RepairAppImageNativeHostOptions = {},
): Promise<RepairAppImageNativeHostResult> => {
  const pathOptions = options.pathOptions ?? {};
  const runtime = detectAppImageRuntime({
    platform: resolveNativeHostPlatform(pathOptions),
    env: pathOptions.env ?? process.env,
  });
  if (!runtime.isAppImage) {
    return { ok: false, repaired: false, reason: 'not-appimage' };
  }
  const getStatus = options.getStatus ?? getNativeHostStatus;
  try {
    const status = await getStatus(pathOptions);
    const browsers = collectRegisteredBrowsers(status);
    if (browsers.length === 0) {
      return { ok: false, repaired: false, reason: 'not-installed' };
    }
    const install = options.install ?? installNativeHost;
    const result = await install(
      { browsers, extensionIds: status.extensionIds },
      pathOptions,
    );
    return {
      ok: result.ok,
      repaired: result.ok,
      install: result,
      reason: result.ok ? undefined : (result.reason ?? 'reinstall-failed'),
    };
  } catch (error) {
    return {
      ok: false,
      repaired: false,
      reason: 'reinstall-failed',
      error: error instanceof Error ? error.message : String(error),
    };
  }
};
