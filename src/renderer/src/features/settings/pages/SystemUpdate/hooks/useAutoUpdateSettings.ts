import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useGetIdeSettings,
  useSetIdeAutoUpdateSettings,
} from '../../../../../apis/autoUpdate';
import type { AutoUpdateSettings, AutoUpdateSettingField } from '../types';

/** 自动更新偏好控制器 */
export interface AutoUpdatePreferencesController {
  /** 当前更新偏好 */
  settings: AutoUpdateSettings;
  /** 正在保存的字段 */
  savingField: AutoUpdateSettingField | null;
  /** 读取或保存失败提示 */
  settingsError: string;
  /** 切换启动自动检查 */
  onToggleEnabled: () => void;
  /** 切换差分下载 */
  onToggleDifferential: () => void;
}

/** 读取并保存 IDE 共享的自动更新偏好 */
export const useAutoUpdatePreferences = (): AutoUpdatePreferencesController => {
  const [, fetchSettings] = useGetIdeSettings();
  const [, fetchSetSettings] = useSetIdeAutoUpdateSettings();
  const [settings, setSettings] = useState<AutoUpdateSettings>({
    enabled: true,
    allowDifferential: true,
  });
  const [savingField, setSavingField] = useState<AutoUpdateSettingField | null>(
    null,
  );
  const [settingsError, setSettingsError] = useState('');
  const savingRef = useRef(false);
  const settingsVersionRef = useRef(0);

  /** 首次进入读取共享设置快照 */
  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      const requestVersion = settingsVersionRef.current;
      try {
        const payload = (await fetchSettings())?.data;
        if (!active || settingsVersionRef.current !== requestVersion) return;
        if (payload?.ok === false) {
          setSettingsError('读取更新设置失败，当前使用默认值');
          return;
        }
        const stored = payload?.settings?.autoUpdate;
        if (stored) {
          setSettings({
            enabled: stored.enabled !== false,
            allowDifferential: stored.allowDifferential !== false,
          });
        }
      } catch {
        if (active && settingsVersionRef.current === requestVersion) {
          setSettingsError('读取更新设置失败，当前使用默认值');
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [fetchSettings]);

  /** 保存单个字段（乐观更新，失败回滚） */
  const saveSetting = useCallback(
    (field: AutoUpdateSettingField, value: boolean): void => {
      if (savingRef.current) return;
      savingRef.current = true;
      settingsVersionRef.current += 1;
      setSavingField(field);
      setSettingsError('');
      setSettings((prev) => ({ ...prev, [field]: value }));
      const patch: Partial<AutoUpdateSettings> =
        field === 'enabled' ? { enabled: value } : { allowDifferential: value };
      void (async () => {
        try {
          const response = (
            await fetchSetSettings({
              data: { action: 'set', settings: { autoUpdate: patch } },
            })
          )?.data;
          if (response?.ok === false) {
            throw new Error(response.error || 'save-failed');
          }
        } catch {
          settingsVersionRef.current += 1;
          setSettings((prev) => ({ ...prev, [field]: !value }));
          setSettingsError('保存更新设置失败，请重试。');
        } finally {
          savingRef.current = false;
          setSavingField(null);
        }
      })();
    },
    [fetchSetSettings],
  );

  /** 切换启动自动检查 */
  const onToggleEnabled = useCallback((): void => {
    saveSetting('enabled', !settings.enabled);
  }, [saveSetting, settings.enabled]);

  /** 切换差分下载 */
  const onToggleDifferential = useCallback((): void => {
    saveSetting('allowDifferential', !settings.allowDifferential);
  }, [saveSetting, settings.allowDifferential]);

  return {
    settings,
    savingField,
    settingsError,
    onToggleEnabled,
    onToggleDifferential,
  };
};
