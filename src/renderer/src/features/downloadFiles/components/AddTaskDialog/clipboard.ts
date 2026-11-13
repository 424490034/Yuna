import { analyzeDownloadInput } from '../../../../../../shared/lib/download-source-input';
import { Storage } from '../../../../utils/storage';

/** 剪贴板自动填充偏好键 */
export const CLIPBOARD_AUTOFILL_STORAGE_KEY =
  'download-center-autofill-clipboard';

/**
 * 读取剪贴板自动填充偏好
 * @returns 是否启用
 */
export const readClipboardAutofillSetting = (): boolean =>
  Storage.get<boolean>(CLIPBOARD_AUTOFILL_STORAGE_KEY, true) !== false;

/**
 * 写入剪贴板自动填充偏好
 * @param enabled 是否启用
 */
export const writeClipboardAutofillSetting = (enabled: boolean): void => {
  Storage.set(CLIPBOARD_AUTOFILL_STORAGE_KEY, enabled);
};

/**
 * 解析剪贴板文本，逐行校验后返回可提交链接
 * 任一行无效或内容为空时返回 null，避免部分填充
 * @param text 剪贴板文本
 * @returns 全部有效的链接，或 null
 */
export const parseClipboardLinks = (text: string): string[] | null => {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  const lines = analyzeDownloadInput(trimmed);
  if (lines.length === 0 || !lines.every((line) => line.valid)) {
    return null;
  }
  return lines.map((line) => line.url);
};
