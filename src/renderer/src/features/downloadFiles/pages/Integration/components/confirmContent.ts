import { t } from '../../../i18n';

/** 确认操作类型 */
export type ConfirmAction =
  | 'native-host'
  | 'protocols'
  | 'desktop-integration'
  | null;

/**
 * 解析危险操作确认文案
 * @param action 确认操作类型
 * @returns 确认文案
 */
export const resolveConfirmContent = (action: ConfirmAction): string => {
  if (action === 'native-host') {
    return t(
      'Uninstall the native messaging host for all registered browsers? The extension will fall back to the local bridge.',
    );
  }
  if (action === 'desktop-integration') {
    return t(
      'Remove the user-level desktop entry, application icon, protocol handlers, and native messaging manifests installed by this app? Your downloads will not be affected.',
    );
  }
  return t(
    'Unregister system protocol handlers? yuna:// and magnet: links will no longer open the download center.',
  );
};
