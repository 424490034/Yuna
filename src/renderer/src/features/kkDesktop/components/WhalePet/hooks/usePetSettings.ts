import { useEffect, useRef, useState } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import { makeTestPetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';

/** 订阅返回值 */
export type PetSettingsState = {
  /** 最新设置快照 */
  settings: PetSettings;
  /** 设置引用（事件回调内读取免闭包依赖） */
  settingsRef: React.MutableRefObject<PetSettings>;
};

/** 主进程默认设置的渲染侧兜底（未收到推送前使用；仅音源优先级按旧口径保持 cue） */
const FALLBACK_SETTINGS: PetSettings = makeTestPetSettings({
  voiceAnnounceSourcePriority: 'cue',
});

/** 订阅桌宠设置快照推送（pet-desktop:event 的 settings 负载） */
export const usePetSettings = (): PetSettingsState => {
  /** 最新设置状态 */
  const [settings, setSettings] = useState<PetSettings>(FALLBACK_SETTINGS);
  /** 设置引用（供事件回调免闭包读取） */
  const settingsRef = useRef<PetSettings>(FALLBACK_SETTINGS);

  /** 挂载订阅 pet 事件并按 settings 负载更新 */
  useEffect(() => {
    const unsubscribe = window.electron?.pet?.onEvent((payload: unknown) => {
      if (
        payload &&
        typeof payload === 'object' &&
        'settings' in payload &&
        typeof (payload as { settings: unknown }).settings === 'object'
      ) {
        const next = (payload as { settings: PetSettings }).settings;
        settingsRef.current = next;
        setSettings(next);
      }
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  return { settings, settingsRef };
};
