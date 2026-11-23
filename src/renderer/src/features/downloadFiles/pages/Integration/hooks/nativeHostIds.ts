import type {
  NativeHostBrowser,
  NativeHostExtensionIdentity,
} from '../../../../../../../main/utils/downloadBridge/nativeHost/types';
import type { TrustedClientInfo } from '../../../../../../../main/utils/downloadBridge/types';

/** 扩展标识表单 */
export interface NativeHostIdForm {
  /** Chrome 扩展标识 */
  chrome: string;
  /** Edge 扩展标识 */
  edge: string;
  /** Firefox 扩展标识 */
  firefox: string;
}

/** 空表单 */
export const EMPTY_NATIVE_HOST_FORM: NativeHostIdForm = {
  chrome: '',
  edge: '',
  firefox: '',
};

/**
 * 从可信客户端提取扩展标识
 * @param clients 可信客户端
 * @returns 表单值
 */
export const detectExtensionIds = (
  clients: TrustedClientInfo[],
): NativeHostIdForm => {
  const result: NativeHostIdForm = { ...EMPTY_NATIVE_HOST_FORM };
  clients.forEach((client) => {
    const browser: NativeHostBrowser =
      client.browser === 'edge'
        ? 'edge'
        : client.browser === 'firefox'
          ? 'firefox'
          : 'chrome';
    const current = result[browser] ? result[browser].split(', ') : [];
    if (!current.includes(client.extensionId)) {
      current.push(client.extensionId);
    }
    result[browser] = current.filter(Boolean).join(', ');
  });
  return result;
};

/**
 * 解析标识文本
 * @param value 原始文本
 * @returns 标识列表
 */
export const parseNativeHostIds = (value: string): string[] =>
  value
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);

/**
 * 合并表单、探测、固定与已安装的扩展标识
 * @param params 合并参数
 * @returns 预填表单
 */
export const resolveNativeHostIdForm = (params: {
  /** 当前表单值 */
  current: NativeHostIdForm;
  /** 已探测标识 */
  detected: NativeHostIdForm;
  /** 已安装清单标识 */
  installed: NativeHostIdForm;
  /** 打包固定标识 */
  fixed: NativeHostExtensionIdentity | null;
}): NativeHostIdForm => ({
  chrome:
    params.current.chrome ||
    params.detected.chrome ||
    params.fixed?.chrome ||
    params.installed.chrome,
  edge:
    params.current.edge ||
    params.detected.edge ||
    params.fixed?.edge ||
    params.installed.edge,
  firefox:
    params.current.firefox ||
    params.detected.firefox ||
    params.fixed?.firefox ||
    params.installed.firefox,
});

/**
 * 查找与打包固定标识不一致的浏览器
 * @param ids 扩展标识映射
 * @param fixed 打包固定标识
 * @returns 不一致的浏览器列表
 */
export const findNativeHostIdMismatches = (
  ids: Record<NativeHostBrowser, string[]>,
  fixed: NativeHostExtensionIdentity | null,
): NativeHostBrowser[] => {
  if (!fixed) {
    return [];
  }
  return (['chrome', 'edge', 'firefox'] as NativeHostBrowser[]).filter(
    (browser) =>
      ids[browser].length > 0 &&
      ids[browser].some((item) => item !== fixed[browser]),
  );
};
