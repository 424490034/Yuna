import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateAddress } from '../../../main/utils/downloadPlugins/sandbox/httpGuard';
import {
  YUNA_PLUGIN_PACKAGE_EXTENSION,
  ZIP_PLUGIN_PACKAGE_EXTENSION,
} from '../../../main/utils/downloadPlugins/external/packageFormat';
import { PluginError } from './errors';

/** 远程插件包大小上限 */
export const MAX_PLUGIN_SOURCE_BYTES = 32 * 1024 * 1024;

/** 远程插件包最大重定向次数 */
export const MAX_PLUGIN_SOURCE_REDIRECTS = 5;

/** 远程插件包下载超时（毫秒） */
export const PLUGIN_SOURCE_TIMEOUT_MS = 15000;

/** 主机解析函数 */
export type PluginResolveHost = (hostname: string) => Promise<string[]>;

/** 默认主机解析 */
export const defaultPluginResolveHost: PluginResolveHost = async (
  hostname,
) => {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
};

/** 判断是否为本地保留域名 */
const isLocalHostname = (hostname: string): boolean =>
  hostname === 'localhost' ||
  hostname.endsWith('.localhost') ||
  hostname.endsWith('.local') ||
  hostname === 'metadata.google.internal';

/**
 * 校验远程插件来源地址
 * 仅允许 http/https，禁止凭据、本地与私网地址。
 * @param raw 原始地址
 * @param resolveHost 主机解析
 * @returns 解析后的地址
 */
export const assertPluginSourceUrl = async (
  raw: string,
  resolveHost: PluginResolveHost = defaultPluginResolveHost,
): Promise<URL> => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PluginError('PLUGIN_SOURCE_INVALID', 400, '插件下载地址不合法');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new PluginError(
      'PLUGIN_SOURCE_UNSUPPORTED_URL',
      400,
      '插件下载地址仅支持 http 或 https',
    );
  }
  if (url.username || url.password) {
    throw new PluginError(
      'PLUGIN_SOURCE_INVALID',
      400,
      '插件下载地址不能包含凭据',
    );
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) {
      throw new PluginError(
        'PLUGIN_SOURCE_INVALID',
        400,
        '插件下载地址禁止指向私有或本地地址',
      );
    }
    return url;
  }
  const normalized = hostname.toLowerCase();
  if (isLocalHostname(normalized)) {
    throw new PluginError(
      'PLUGIN_SOURCE_INVALID',
      400,
      '插件下载地址禁止指向私有或本地地址',
    );
  }
  let records: string[];
  try {
    records = await resolveHost(normalized);
  } catch {
    throw new PluginError(
      'PLUGIN_SOURCE_DOWNLOAD_FAILED',
      502,
      '插件下载地址无法解析',
    );
  }
  if (
    records.length === 0 ||
    records.some((address) => isPrivateAddress(address))
  ) {
    throw new PluginError(
      'PLUGIN_SOURCE_INVALID',
      400,
      '插件下载地址禁止指向私有或本地地址',
    );
  }
  return url;
};

/** 判断是否为重定向状态 */
export const isSourceRedirect = (status: number): boolean =>
  status === 301 ||
  status === 302 ||
  status === 303 ||
  status === 307 ||
  status === 308;

/** 取消响应体 */
export const cancelSourceBody = async (
  response: Response,
): Promise<void> => {
  await response.body?.cancel().catch(() => undefined);
};

/** 解析下载包扩展名 */
export const resolveSourceExtension = (url: URL): string =>
  url.pathname.toLowerCase().endsWith(YUNA_PLUGIN_PACKAGE_EXTENSION)
    ? YUNA_PLUGIN_PACKAGE_EXTENSION
    : ZIP_PLUGIN_PACKAGE_EXTENSION;
