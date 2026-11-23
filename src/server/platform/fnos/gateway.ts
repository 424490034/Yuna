import type { IncomingHttpHeaders } from 'node:http';
import { isNasIdentifier } from '../nas/identity';
import type { NasGateway, NasRequestContext } from '../nas/types';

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
 * 创建 fnOS 网关身份适配器
 * 仅接受受信 Unix 监听上的网关身份头
 * @returns 网关
 */
export const createFnosGateway = (): NasGateway => ({
  platform: 'fnos',

  async authenticate(context: NasRequestContext) {
    const rawUserId = readHeader(context.headers, 'x-trim-userid');
    const username = readHeader(context.headers, 'x-trim-username');
    const admin = readHeader(context.headers, 'x-trim-isadmin');
    if (!rawUserId || !username || !admin) {
      return null;
    }
    if (!/^(0|[1-9]\d*)$/.test(rawUserId)) {
      return null;
    }
    const userId = Number(rawUserId);
    if (
      !Number.isSafeInteger(userId) ||
      userId < 0 ||
      userId >= 0xffffffff ||
      !isNasIdentifier(username) ||
      (admin !== 'true' && admin !== 'false')
    ) {
      return null;
    }
    return {
      platform: 'fnos',
      userId: rawUserId,
      username,
      administrator: admin === 'true',
    };
  },
});
