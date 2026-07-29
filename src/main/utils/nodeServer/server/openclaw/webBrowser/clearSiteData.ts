import type { LogicFuncProps } from '../../../router';
import { session } from 'electron';
import { WEB_BROWSER_PARTITION } from '../../../../../../shared/openclaw/web-browser';

/** 清除 Web Browser 的所有站点数据（Cookie、缓存、存储等） */
export default async function (_props: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const webSession = session.fromPartition(WEB_BROWSER_PARTITION);
    await Promise.all([
      webSession.clearCache(),
      webSession.clearStorageData({
        storages: ['cachestorage', 'localstorage', 'indexdb', 'serviceworkers'],
      }),
    ]);
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : '清除站点数据失败' };
  }
}