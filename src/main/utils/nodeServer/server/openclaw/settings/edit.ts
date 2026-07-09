import { setSetting, getAllSettings } from '../../../../openclaw/utils/store';
import type { LogicFuncProps } from '../../../router';
import type { AppSettings } from '../../../../openclaw/utils/store';

/** 编辑设置（本地 store.ts 写入，与 YuanX 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = (requestBody.body || {}) as {
      key?: string;
      value?: unknown;
      settings?: Partial<AppSettings>;
    };
    if (body.key && body.value !== undefined) {
      await setSetting(body.key as keyof AppSettings, body.value as AppSettings[keyof AppSettings]);
      return { success: true };
    }
    if (body.settings && typeof body.settings === 'object') {
      const entries = Object.entries(body.settings) as Array<[keyof AppSettings, AppSettings[keyof AppSettings]]>;
      for (const [key, value] of entries) {
        await setSetting(key, value);
      }
      return { success: true };
    }
    const settings = await getAllSettings();
    return { success: true, data: settings };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
