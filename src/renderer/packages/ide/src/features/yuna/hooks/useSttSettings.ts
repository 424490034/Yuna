/**
 * 语音输入设置读取：挂载时读取 settings 的 stt 域，并订阅设置变更广播实时刷新。
 *
 * 链路：settings:get → /ide/settings/rpc → ide-yuna-settings stt 域；
 * 广播携带 stt 补丁时本地合并回显，仅旧版/跳号/外部变更才回退全量 get。
 */

import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_STT_SETTINGS,
  normalizeSttSettings,
  type SttSettings,
} from '../../../../../../../shared/ide/sttSettings';
import {
  applySettingsChangePatch,
  type SettingsChangePayload,
} from './settingsChangePatch';

/** settings:get 快照中与本 hook 相关的形状 */
type SettingsSnapshot = { stt?: unknown } & Record<string, unknown>;

/**
 * 读取语音输入设置
 *
 * @returns stt 设置（加载完成前为默认值）
 */
export function useSttSettings(): SttSettings {
  const [settings, setSettings] = useState<SttSettings>(DEFAULT_STT_SETTINGS);
  // info 本地快照与已应用版本：补丁按域合并、乱序丢弃、跳号回退全量
  const snapshotRef = useRef<Record<string, unknown>>({});
  const versionRef = useRef<number | null>(null);

  useEffect(() => {
    const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
    if (!shell) {
      return undefined;
    }
    let cancelled = false;
    /** 全量读取 stt 域（旧版广播/外部变更回退路径） */
    const load = (): void => {
      void shell
        .invoke('settings:get')
        .then((snapshot) => {
          if (cancelled) {
            return;
          }
          const record = snapshot && typeof snapshot === 'object'
            ? (snapshot as SettingsSnapshot)
            : {};
          snapshotRef.current = record;
          setSettings(normalizeSttSettings(record.stt));
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = shell.subscribeSettingsChanged?.((payload) => {
      const result = applySettingsChangePatch({
        current: snapshotRef.current,
        payload: payload as SettingsChangePayload | undefined,
        lastVersion: versionRef.current,
        wantedDomains: ['stt'],
      });
      if (result.mode === 'patch') {
        snapshotRef.current = result.settings;
        versionRef.current = result.version;
        setSettings(normalizeSttSettings(result.settings.stt));
        return;
      }
      if (result.mode === 'full') {
        // info 全量回退后重置版本基线：下一次补丁按快照合并，避免持续跳号
        versionRef.current = null;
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
