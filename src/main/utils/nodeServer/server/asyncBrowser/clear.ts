import { session } from 'electron';
import { ASYNC_BROWSER_PARTITION } from './session';

export type AsyncBrowserClearReq = Record<string, never>;

export type AsyncBrowserClearResp = {
  ok: boolean;
  error?: string;
};

/** /async/browser/clear 入口：清理浏览器会话分区的存储与缓存 */
export default async function (): Promise<AsyncBrowserClearResp> {
  try {
    const ses = session.fromPartition(ASYNC_BROWSER_PARTITION);
    await ses.clearStorageData({});
    await ses.clearCache();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `clear-failed: ${(error as Error).message}` };
  }
}
