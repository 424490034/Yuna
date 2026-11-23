import { BridgeError } from './errors';
import {
  assertExtensionOrigin,
  isFirefoxSourceUuid,
  isValidExtensionId,
} from './security';
import type { BridgeBrowser } from './types';

/** 本地桥受信扩展 ID 环境变量 */
export const TRUSTED_EXTENSION_IDS_ENV =
  'YUNA_DOWNLOAD_BRIDGE_ALLOWED_EXTENSION_IDS';

/**
 * 解析受信扩展 ID 列表
 * @param raw 逗号或分号分隔的扩展 ID
 * @returns 去重后的扩展 ID
 */
export const parseTrustedExtensionIds = (raw: string | undefined): string[] => {
  if (!raw || raw.trim() === '') {
    return [];
  }
  const result: string[] = [];
  for (const entry of raw.split(/[,;\s]+/)) {
    const value = entry.trim();
    if (!value || result.includes(value)) {
      continue;
    }
    if (
      !isValidExtensionId('chromium', value) &&
      !isValidExtensionId('firefox', value)
    ) {
      throw new Error(`受信扩展 ID 格式不合法: ${value}`);
    }
    result.push(value);
  }
  return result;
};

/**
 * 判断扩展 ID 是否在受信列表
 * 列表为空时保留既有配对兼容，仅依赖格式、来源绑定与人工确认
 * @param trusted 受信扩展 ID 列表
 * @param browser 浏览器类型
 * @param extensionId 扩展 ID
 * @returns 是否受信
 */
export const isTrustedExtensionId = (
  trusted: readonly string[] | undefined,
  browser: BridgeBrowser,
  extensionId: string,
): boolean => {
  if (!trusted || trusted.length === 0) {
    return isValidExtensionId(browser, extensionId);
  }
  if (browser === 'firefox') {
    // 清单 ID 只服务于原生消息白名单，无法与 moz-extension 来源 UUID 对应；
    // 未配置 UUID 时回退到来源 UUID 格式校验，配置后按 UUID 严格匹配。
    const uuidEntries = trusted.filter(isFirefoxSourceUuid);
    if (uuidEntries.length === 0) {
      return isFirefoxSourceUuid(extensionId);
    }
    return uuidEntries.includes(extensionId);
  }
  return trusted.includes(extensionId);
};

/**
 * 校验受信扩展身份并返回规范化来源
 * @param params 校验参数
 * @returns 已验证来源
 */
export const assertTrustedExtensionIdentity = (params: {
  origin: string | undefined;
  browser: BridgeBrowser;
  extensionId: string;
  trusted: readonly string[] | undefined;
}): string => {
  const { origin, browser, extensionId, trusted } = params;
  const verifiedOrigin = assertExtensionOrigin({ origin, browser, extensionId });
  if (!isTrustedExtensionId(trusted, browser, extensionId)) {
    throw new BridgeError('extension-rejected', '扩展 ID 不在受信列表', 403);
  }
  return verifiedOrigin;
};
