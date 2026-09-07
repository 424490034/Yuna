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
    await ses.clearStorageData({});
    await ses.clearCache();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `clear-failed: ${(error as Error).message}` };
  }
}
