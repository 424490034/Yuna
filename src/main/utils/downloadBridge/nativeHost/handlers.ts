import type { LogicFuncProps } from '../../nodeServer/router';
import { BridgeError } from '../errors';
import { asRecord } from '../httpHelpers';
import { assertLocalRequest } from '../localRequest';
import { NATIVE_HOST_BROWSERS } from './constants';
import { installNativeHost, uninstallNativeHost } from './installer';
import { getNativeHostStatus } from './status';
import type {
  NativeHostBrowser,
  NativeHostExtensionIds,
  NativeHostInstallResult,
  NativeHostStatus,
  NativeHostUninstallResult,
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
 * 读取原生消息主机状态
 * @param props 路由参数
 * @returns 主机状态
 */
export const downloadBridgeNativeHostStatus = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<NativeHostStatus> => {
  assertLocalRequest(props);
  return getNativeHostStatus();
};

/**
 * 安装原生消息主机
 * @param props 路由参数
 * @returns 安装结果
 */
export const downloadBridgeNativeHostInstall = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<NativeHostInstallResult> => {
  assertLocalRequest(props);
  const body = asRecord(props.requestBody.body);
  try {
    return await installNativeHost({
      browsers: readBrowserArray(body.browsers),
      extensionIds: readExtensionIds(body.extensionIds),
    });
  } catch (error) {
    throw new BridgeError(
      'protocol',
      error instanceof Error ? error.message : '原生消息主机安装失败',
      400,
    );
  }
};

/**
 * 卸载原生消息主机
 * @param props 路由参数
 * @returns 卸载结果
 */
export const downloadBridgeNativeHostUninstall = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<NativeHostUninstallResult> => {
  assertLocalRequest(props);
  const body = props.requestBody.body ? asRecord(props.requestBody.body) : {};
  return uninstallNativeHost(readBrowserArray(body.browsers));
};
