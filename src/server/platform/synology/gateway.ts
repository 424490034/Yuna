import type { IncomingHttpHeaders } from 'node:http';
import { parseDsmContext } from './api';
import type { SynologyAccounts } from './accounts';
import type { NasGateway, NasRequestContext } from '../nas/types';

/** Synology 网关选项 */
export interface SynologyGatewayOptions {
  /** 账号权威 */
  accounts: SynologyAccounts;
  /** 校验超时（毫秒） */
  timeoutMs: number;
}

/**
 * 读取单个请求头
 * @param headers 请求头
 * @param name 名称
 * @returns 字符串或 undefined
 */
const readHeader = (
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined => {
  const value = headers[name.toLowerCase()];
  if (Array.isArray(value)) {
    return value[0];
  }
  return typeof value === 'string' ? value : undefined;
};

/**
 * 创建 Synology DSM 身份网关
 * 仅接受受信监听注入的会话上下文头
 * @param options 选项
 * @returns 网关
 */
export const createSynologyGateway = (
  options: SynologyGatewayOptions,
): NasGateway => ({
  platform: 'synology',

  async authenticate(context: NasRequestContext) {
    const cookie = readHeader(context.headers, 'cookie');
    const remoteAddress = readHeader(
      context.headers,
      'x-yuna-dsm-remote-addr',
    );
    const serverAddress = readHeader(
      context.headers,
      'x-yuna-dsm-server-addr',
    );
    const serverPort = Number(
      readHeader(context.headers, 'x-yuna-dsm-server-port') ?? '',
    );
    const scheme = readHeader(context.headers, 'x-yuna-dsm-scheme');
    if (
      !cookie ||
      !remoteAddress ||
      !serverAddress ||
      !scheme ||
      !Number.isInteger(serverPort)
    ) {
      return null;
    }
    const parsed = parseDsmContext({
      cookie,
      remoteAddress,
      serverAddress,
      serverPort,
      scheme,
      host: readHeader(context.headers, 'host'),
      userAgent: readHeader(context.headers, 'user-agent'),
    });
    if (!parsed) {
      return null;
    }
    return options.accounts.authenticate(
      parsed,
      AbortSignal.timeout(options.timeoutMs),
    );
  },
});
