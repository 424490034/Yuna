import { useCallback, useMemo, useState } from 'react';
import {
  useLoadAppSettings,
  useRestartApp,
  useSaveAppSettings,
  type AppSettingsSnapshot,
} from '../../../../../apis/appSettings';
import { useMessage } from '../../../../../hooks/useMessage';

/** 默认设置，用于首屏占位 */
const DEFAULT_SETTINGS: AppSettingsSnapshot = {
  openAtLogin: false,
  startMinimized: false,
  closeAction: 'quit',
  confirmBeforeExit: false,
  hardwareAcceleration: true,
  trayTheme: 'auto',
  traySpeedometer: false,
  showProgressBar: true,
};

/** 判断两组设置是否一致 */
export const isSameSettings = (
  left: AppSettingsSnapshot,
  right: AppSettingsSnapshot,
): boolean =>
  left.openAtLogin === right.openAtLogin &&
  left.startMinimized === right.startMinimized &&
  left.closeAction === right.closeAction &&
  left.confirmBeforeExit === right.confirmBeforeExit &&
  left.hardwareAcceleration === right.hardwareAcceleration &&
  left.trayTheme === right.trayTheme &&
  left.traySpeedometer === right.traySpeedometer &&
  left.showProgressBar === right.showProgressBar;

/** 提取错误信息 */
const getErrorMessage = (error: unknown): string => {
  const response = (error as { response?: { data?: { message?: string } } })
    ?.response;
  return response?.data?.message ?? '保存失败，请重试';
};

/** 应用设置状态与操作 */
export const useApplicationSettings = () => {
  const { success, error } = useMessage();
  const [{ data, loading, error: loadError }, reload] = useLoadAppSettings();
  const [, saveFetch] = useSaveAppSettings();
  const [, restartFetch] = useRestartApp();

  /** 保存中 */
  const [saving, setSaving] = useState(false);

  /** 重启中 */
  const [restarting, setRestarting] = useState(false);

  /** 重启确认弹窗 */
  const [restartOpen, setRestartOpen] = useState(false);

  /** 已保存的设置 */
  const saved = useMemo(
    () => data?.settings ?? DEFAULT_SETTINGS,
    [data?.settings],
  );

  /** 保存设置 */
  const save = useCallback(
    async (values: AppSettingsSnapshot) => {
      setSaving(true);
      try {
        const response = await saveFetch({ data: { settings: values } });
        const result = response.data;
        success('应用设置已保存');
        if (result?.restartRequired) {
          setRestartOpen(true);
        }
        reload();
      } catch (e) {
        error(getErrorMessage(e));
      } finally {
        setSaving(false);
      }
    },
    [error, reload, saveFetch, success],
  );

  /** 关闭重启弹窗 */
  const closeRestart = useCallback(() => {
    setRestartOpen(false);
  }, []);

  /** 立即重启应用 */
  const restart = useCallback(async () => {
    setRestarting(true);
    try {
      await restartFetch();
    } catch (e) {
      error(getErrorMessage(e));
      setRestarting(false);
    }
  }, [error, restartFetch]);

  return {
    saved,
    loading,
    loadError,
    saving,
    restartOpen,
    restarting,
    save,
    closeRestart,
    restart,
  };
};

export { DEFAULT_SETTINGS };
