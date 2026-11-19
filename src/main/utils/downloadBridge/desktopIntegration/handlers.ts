import type { LogicFuncProps } from '../../nodeServer/router';
import { BridgeError } from '../errors';
import { asRecord } from '../httpHelpers';
import { assertLocalRequest } from '../localRequest';
import { NATIVE_HOST_BROWSERS } from '../nativeHost';
import type {
  NativeHostBrowser,
  NativeHostExtensionIds,
} from '../nativeHost';
import { installDesktopIntegration, uninstallDesktopIntegration } from './installer';
import { getDesktopIntegrationStatus } from './status';
import type {
  DesktopIntegrationInstallResult,
  DesktopIntegrationStatus,
  DesktopIntegrationUninstallResult,
} from './types';

/**
 * 读取字符串数组
 * @param value 原始值
 * @returns 字符串数组
 */
const readStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

/**
 * 读取浏览器列表
 * @param value 原始值
 * @returns 浏览器列表
 */
const readBrowserArray = (value: unknown): NativeHostBrowser[] => {
  const items = readStringArray(value);
  return items.filter((item): item is NativeHostBrowser =>
    NATIVE_HOST_BROWSERS.includes(item as NativeHostBrowser),
  );
};

/**
 * 读取扩展标识映射
 * @param value 原始值
 * @returns 扩展标识映射
 */
const readExtensionIds = (value: unknown): Partial<NativeHostExtensionIds> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const record = value as Record<string, unknown>;
  return {
    chrome: readStringArray(record.chrome),
    edge: readStringArray(record.edge),
    firefox: readStringArray(record.firefox),
  };
};

/**
 * 读取桌面集成状态
 * @param props 路由参数
 * @returns 桌面集成状态
 */
export const downloadBridgeDesktopIntegrationStatus = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<DesktopIntegrationStatus> => {
  assertLocalRequest(props);
  return getDesktopIntegrationStatus();
};

/**
 * 安装桌面集成
 * @param props 路由参数
 * @returns 安装结果
 */
export const downloadBridgeDesktopIntegrationInstall = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<DesktopIntegrationInstallResult> => {
  assertLocalRequest(props);
  const body = props.requestBody.body ? asRecord(props.requestBody.body) : {};
  try {
    return await installDesktopIntegration({
      browsers: readBrowserArray(body.browsers),
      extensionIds: readExtensionIds(body.extensionIds),
    });
  } catch (error) {
    throw new BridgeError(
      'protocol',
      error instanceof Error ? error.message : '桌面集成安装失败',
      400,
    );
  }
};

/**
 * 卸载桌面集成
 * @param props 路由参数
 * @returns 卸载结果
 */
export const downloadBridgeDesktopIntegrationUninstall = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<DesktopIntegrationUninstallResult> => {
  assertLocalRequest(props);
  return uninstallDesktopIntegration();
};
