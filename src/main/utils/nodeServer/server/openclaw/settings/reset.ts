import { resetSettings, getAllSettings } from '../../../../openclaw/utils/store';

/** 重置设置（本地 store.ts 重置，与 YuanX 一致） */
export default async function () {
  try {
    await resetSettings();
    const settings = await getAllSettings();
    return { success: true, settings };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
