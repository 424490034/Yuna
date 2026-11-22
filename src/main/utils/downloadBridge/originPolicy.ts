import { LIMITS } from './constants';
import { BridgeError } from './errors';
import type { BridgeBrowser } from './types';

/** Chromium 扩展来源表达式 */
const CHROMIUM_ORIGIN_PATTERN = /^chrome-extension:\/\/([a-p]{32})$/;

/** Firefox 扩展来源表达式 */
const FIREFOX_ORIGIN_PATTERN =
  /^moz-extension:\/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Chromium 扩展 ID 表达式 */
const CHROMIUM_ID_PATTERN = /^[a-p]{32}$/;

/** Firefox 扩展 UUID 表达式 */
const FIREFOX_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Firefox 扩展 ID 表达式，兼容清单 ID 与来源 UUID */
const FIREFOX_ID_PATTERN =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9._-]+@[A-Za-z0-9.-]+)$/i;

/** 安装标识表达式 */
const INSTALLATION_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

/** 主机头表达式 */
const HOST_HEADER_PATTERN = /^(?:127\.0\.0\.1|localhost|\[::1\]):(\d{1,5})$/;

/** 扩展来源解析结果 */
export interface ExtensionOriginInfo {
  /** 来源协议类型 */
  kind: 'chromium' | 'firefox';
  /** 来源中的扩展 ID */
  host: string;
}

/**
 * 解析扩展来源
 * @param origin Origin 头
 * @returns 解析结果，非扩展来源返回 null
 */
export const parseExtensionOrigin = (
  origin: string | undefined,
): ExtensionOriginInfo | null => {
  if (!origin) {
    return null;
  }
  const chromium = CHROMIUM_ORIGIN_PATTERN.exec(origin);
  if (chromium) {
    return { kind: 'chromium', host: chromium[1] };
  }
  return FIREFOX_ORIGIN_PATTERN.test(origin)
    ? { kind: 'firefox', host: origin.slice('moz-extension://'.length) }
    : null;
};

/**
 * 判断来源是否为扩展来源
 * @param origin Origin 头
 * @returns 是否为扩展来源
 */
export const isExtensionOrigin = (origin: string | undefined): boolean =>
  parseExtensionOrigin(origin) !== null;

/**
 * 校验扩展来源与声明的扩展 ID 是否匹配
 * @param params 校验参数
 * @returns 规范化来源
 */
export const assertExtensionOrigin = (params: {
  origin: string | undefined;
  browser: BridgeBrowser;
  extensionId: string;
}): string => {
  const { origin, browser, extensionId } = params;
  const parsed = parseExtensionOrigin(origin);
  if (!parsed || !origin) {
    throw new BridgeError('origin-rejected', '扩展来源无效', 403);
  }
  if (browser === 'firefox') {
    if (
      parsed.kind !== 'firefox' ||
      !FIREFOX_UUID_PATTERN.test(extensionId)
    ) {
      throw new BridgeError(
        'origin-rejected',
        'Firefox 扩展身份必须使用来源 UUID',
        403,
      );
    }
    if (parsed.host.toLowerCase() !== extensionId.toLowerCase()) {
      throw new BridgeError('extension-rejected', 'Firefox 扩展 ID 与来源不一致', 403);
    }
    return origin;
  }
  if (parsed.kind !== 'chromium' || !CHROMIUM_ID_PATTERN.test(extensionId)) {
    throw new BridgeError('origin-rejected', 'Chromium 扩展来源不匹配', 403);
  }
  if (parsed.host !== extensionId) {
    throw new BridgeError('extension-rejected', '扩展 ID 与来源不一致', 403);
  }
  return origin;
};

/**
 * 校验已配对客户端的来源仍然有效
 * @param params 校验参数
 * @returns 是否有效
 */
export const isClientOriginValid = (params: {
  origin: string | undefined;
  browser: BridgeBrowser;
  extensionId: string;
  storedOrigin: string;
}): boolean => {
  const { origin, browser, extensionId, storedOrigin } = params;
  const parsed = parseExtensionOrigin(origin);
  if (!parsed || !origin || origin !== storedOrigin) {
    return false;
  }
  if (browser === 'firefox') {
    return (
      parsed.kind === 'firefox' &&
      FIREFOX_UUID_PATTERN.test(extensionId) &&
      parsed.host.toLowerCase() === extensionId.toLowerCase()
    );
  }
  return parsed.kind === 'chromium' && parsed.host === extensionId;
};

/**
 * 校验安装标识
 * @param value 安装标识
 * @returns 是否合法
 */
export const isValidInstallationId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= LIMITS.installationId &&
  INSTALLATION_ID_PATTERN.test(value);

/**
 * 判断是否为 Firefox 来源 UUID
 * @param value 扩展标识
 * @returns 是否为来源 UUID
 */
export const isFirefoxSourceUuid = (value: unknown): value is string =>
  typeof value === 'string' && FIREFOX_UUID_PATTERN.test(value);

/**
 * 校验扩展 ID 格式
 * @param browser 浏览器类型
 * @param extensionId 扩展 ID
 * @returns 是否合法
 */
export const isValidExtensionId = (
  browser: BridgeBrowser,
  extensionId: unknown,
): extensionId is string =>
  typeof extensionId === 'string' &&
  extensionId.length <= LIMITS.extensionId &&
  (browser === 'firefox'
    ? FIREFOX_ID_PATTERN.test(extensionId)
    : CHROMIUM_ID_PATTERN.test(extensionId));

/**
 * 校验 Host 头，防止 DNS 重绑定
 * @param host Host 头
 * @param port 实际监听端口
 * @returns 是否合法
 */
export const isValidHostHeader = (host: string | undefined, port: number): boolean => {
  if (!host) {
    return false;
  }
  const matched = HOST_HEADER_PATTERN.exec(host);
  return matched !== null && Number(matched[1]) === port;
};
