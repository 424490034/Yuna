import { installNativeHost, NATIVE_HOST_BROWSERS, uninstallNativeHost } from '../nativeHost';
import type {
  NativeHostBrowser,
  NativeHostStatus,
} from '../nativeHost';
import type {
  DesktopIntegrationInstallInput,
  DesktopIntegrationOptions,
} from './types';

/**
 * 读取需要安装原生主机的浏览器
 * @param input 安装参数
 * @returns 浏览器列表
 */
export const resolveNativeHostBrowsers = (
  input: DesktopIntegrationInstallInput,
): NativeHostBrowser[] => {
  const ids = input.extensionIds ?? {};
  if (input.browsers?.length) {
    return input.browsers.filter((browser) => (ids[browser]?.length ?? 0) > 0);
  }
  return NATIVE_HOST_BROWSERS.filter(
    (browser) => (ids[browser]?.length ?? 0) > 0,
  );
};

/**
 * 安装原生消息主机
 * @param input 安装参数
 * @param browsers 浏览器列表
 * @param options 路径参数
 * @returns 安装结果
 */
export const installDesktopNativeHost = (
  input: DesktopIntegrationInstallInput,
  browsers: NativeHostBrowser[],
  options: DesktopIntegrationOptions,
) => {
  const install =
    options.installNativeHost ??
    ((payload: DesktopIntegrationInstallInput,
      pathOptions: Parameters<typeof installNativeHost>[1]) =>
      installNativeHost(
        {
          browsers: payload.browsers,
          extensionIds: payload.extensionIds ?? {},
        },
        pathOptions,
      ));
  return install(
    { browsers, extensionIds: input.extensionIds ?? {} },
    options,
  );
};

/**
 * 回滚原生主机新增登记
 * @param options 路径参数
 * @param browsers 本次安装的浏览器
 * @param before 安装前状态
 */
export const rollbackNativeHost = async (
  options: DesktopIntegrationOptions,
  browsers: NativeHostBrowser[],
  before: NativeHostStatus | null,
): Promise<void> => {
  const registered = new Set(
    before?.browsers
      .filter((item) => item.registered)
      .map((item) => item.browser) ?? [],
  );
  const newlyRegistered = browsers.filter((browser) => !registered.has(browser));
  if (newlyRegistered.length > 0) {
    try {
      await uninstallNativeHost(newlyRegistered, options);
    } catch {
      // info 原生主机回滚失败不阻断桌面入口回滚
    }
  }
};
