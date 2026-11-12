import { useEffect, useRef, useState } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';

/** 订阅返回值 */
export type PetSettingsState = {
  /** 最新设置快照 */
  settings: PetSettings;
  /** 设置引用（事件回调内读取免闭包依赖） */
  settingsRef: React.MutableRefObject<PetSettings>;
};

/** 主进程默认设置的渲染侧兜底（未收到推送前使用；与 petSettingsStore 默认一致） */
const FALLBACK_SETTINGS: PetSettings = {
  skin: 'whale',
  enabled: true,
  soundEnabled: true,
  soundVolume: 60,
  soundDataUrl: '',
  voiceAnnounceEnabled: true,
  voiceAnnounceVolume: 80,
  voiceAnnounceSourcePriority: 'cue',
  voiceAnnounceApproval: true,
  voiceAnnounceWorkStart: true,
  voiceAnnounceWorkEnd: true,
  voiceAnnounceSubtask: true,
  voiceAnnounceLongWork: true,
  voiceAnnounceMilestone: true,
  voiceAnnounceInteraction: true,
  workOutputBubble: true,
  subagentBubble: true,
  bubbleNotice: true,
  downloadNotice: false,
  pomodoroEnabled: true,
  pomodoroMinutes: 25,
  nightCareEnabled: true,
  nightCareMinutes: 20,
  theaterEnabled: true,
  size: 260,
  posX: null,
  posY: null,
  clickToIde: true,
  /** 联动启动（IDE 后端就绪后自动拉起桌宠窗口；默认关闭） */
  launchWithIde: false,
  costEnabled: true,
  pricing: [],
  pricingCurrency: 'USD',
  usdToCny: 6.6693,
  peakMode: 'multiplier',
  peakMultiplier: 2,
  peakHours: [
    { start: 9, end: 12 },
    { start: 14, end: 18 },
  ],
  holidays: [],
  workdays: [],
};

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
