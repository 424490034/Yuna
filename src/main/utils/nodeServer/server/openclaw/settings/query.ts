import { getAllSettings, getSetting } from '../../../../openclaw/utils/store';
import type { LogicFuncProps } from '../../../router';

/** 查询设置（本地 store.ts 读取，与 YuanX 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = (requestBody.body || {}) as { key?: string };
    if (body.key) {
      const value = await getSetting(body.key as Parameters<typeof getSetting>[0]);
      return { success: true, value };
    }
    const settings = await getAllSettings();
    return { success: true, data: settings };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
