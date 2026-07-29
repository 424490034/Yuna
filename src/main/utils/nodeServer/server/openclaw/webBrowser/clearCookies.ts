import type { LogicFuncProps } from '../../../router';
import { session } from 'electron';
import { WEB_BROWSER_PARTITION } from '../../../../../../shared/openclaw/web-browser';

/** 清除 Web Browser 的 Cookie */
export default async function (_props: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const webSession = session.fromPartition(WEB_BROWSER_PARTITION);
    await webSession.clearStorageData({ storages: ['cookies'] });
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : '清除 Cookie 失败' };
  }
}