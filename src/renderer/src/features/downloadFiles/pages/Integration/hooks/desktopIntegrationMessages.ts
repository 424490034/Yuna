import { t } from '../../../i18n';

/**
 * 解析安装失败原因
 * @param reason 失败原因
 * @returns 用户提示
 */
export const resolveInstallReason = (reason?: string): string => {
  switch (reason) {
    case 'unsupported-platform':
      return t('Linux desktop integration is only available on Linux');
    case 'missing-exec-path':
      return t('No valid AppImage or executable path was detected');
    case 'icon-source-missing':
      return t('Bundled application icon is missing');
    case 'icon-read-failed':
      return t('Failed to read the bundled application icon');
    case 'foreign-desktop-entry':
      return t(
        'The desktop entry is managed by another application and was not overwritten',
      );
    case 'foreign-icon':
      return t(
        'The application icon path already exists and was not overwritten',
      );
    case 'write-failed':
      return t(
        'Failed to write desktop integration files; check home directory permissions',
      );
    case 'native-host-failed':
      return t(
        'Native messaging host installation failed; desktop files were rolled back',
      );
    default:
      return reason ?? t('Desktop integration installation failed');
  }
};

/**
 * 解析卸载失败原因
 * @param reason 失败原因
 * @returns 用户提示
 */
export const resolveUninstallReason = (reason?: string): string => {
  switch (reason) {
    case 'unsupported-platform':
      return t('Linux desktop integration is only available on Linux');
    case 'native-host-failed':
      return t(
        'Native messaging host removal failed; desktop files were kept',
      );
    case 'remove-failed':
      return t(
        'Failed to remove desktop integration files; changes were rolled back',
      );
    default:
      return reason ?? t('Desktop integration uninstall failed');
  }
};
