/**
 * 语音输入设置读取：挂载时读取 settings 的 stt 域，并订阅设置变更广播实时刷新。
 *
 * 链路：settings:get → /ide/settings/rpc → ide-yuna-settings stt 域。
 */

import { useEffect, useState } from 'react';
import {
  DEFAULT_STT_SETTINGS,
  normalizeSttSettings,
  type SttSettings,
} from '../../../../../../../shared/ide/sttSettings';

/** settings:get 快照中与本 hook 相关的形状 */
type SettingsSnapshot = { stt?: unknown } & Record<string, unknown>;

/** 判断设置变更路径是否影响语音输入域 */
function isSttPath(path: string | undefined): boolean {
  const normalized = (path ?? '').trim();
  return normalized === '' || normalized === 'stt' || normalized.startsWith('stt.');
}

/**
 * 读取语音输入设置
 *
 * @returns stt 设置（加载完成前为默认值）
 */
export function useSttSettings(): SttSettings {
  const [settings, setSettings] = useState<SttSettings>(DEFAULT_STT_SETTINGS);

  useEffect(() => {
    const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
    if (!shell) {
      return undefined;
    }
    let cancelled = false;
    /** 重新读取 stt 域 */
    const load = (): void => {
      void shell
        .invoke('settings:get')
        .then((snapshot) => {
          if (!cancelled) {
            setSettings(normalizeSttSettings((snapshot as SettingsSnapshot | undefined)?.stt));
          }
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = shell.subscribeSettingsChanged?.((payload) => {
      if (isSttPath(payload?.path)) {
        load();
      }
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  return settings;
}
