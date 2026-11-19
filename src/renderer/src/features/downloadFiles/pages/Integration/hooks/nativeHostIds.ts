import type { NativeHostBrowser } from '../../../../../../../main/utils/downloadBridge/nativeHost/types';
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
