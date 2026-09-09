import { session } from 'electron';
import { YUNA_BROWSER_PARTITION } from './session';

export type YunaBrowserClearReq = Record<string, never>;

export type YunaBrowserClearResp = {
  ok: boolean;
  error?: string;
};

/** /yuna/browser/clear 入口：清理浏览器会话分区的存储与缓存 */
export default async function (): Promise<YunaBrowserClearResp> {
  try {
    const ses = session.fromPartition(YUNA_BROWSER_PARTITION);
    // info 对齐上游清理范围：全部站点存储 + 缓存 + 认证缓存 + DNS 解析缓存 + 存活连接
    await ses.clearStorageData({
      storages: [
        'cachestorage',
        'cookies',
        'filesystem',
        'indexdb',
        'localstorage',
        'shadercache',
        'websql',
        'serviceworkers',
      ],
    });
    await ses.clearCache();
    await ses.clearAuthCache();
    await ses.clearHostResolverCache();
    await ses.closeAllConnections();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `clear-failed: ${(error as Error).message}` };
  }
}
