import { useEffect, useRef, useState } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import type { PetInstanceConfig } from '../../../../../../../main/utils/petDesktop/petSettingsSchema';
import { makeTestPetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import { syncPetPacks, type PetPackView } from './packRegistry';

/** 订阅返回值 */
export type PetSettingsState = {
  /** 最新设置快照 */
  settings: PetSettings;
  /** 设置引用（事件回调内读取免闭包依赖） */
  settingsRef: React.MutableRefObject<PetSettings>;
  /** 最新实例列表快照 */
  pets: PetInstanceConfig[];
  /** 实例列表引用（状态上报内读取免闭包依赖） */
  petsRef: React.MutableRefObject<PetInstanceConfig[]>;
  /** 最新素材包列表（实例 packRoot 消费；引用稳定性由注册表内部保证） */
  packs: PetPackView[];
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
  /** 最新实例列表状态 */
  const [pets, setPets] = useState<PetInstanceConfig[]>([]);
  /** 实例列表引用（供状态上报免闭包读取） */
  const petsRef = useRef<PetInstanceConfig[]>([]);
  /** 最新素材包列表状态 */
  const [packs, setPacks] = useState<PetPackView[]>([]);

  /** 挂载订阅 pet 事件并按 settings/pets/packs 负载更新 */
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
      // info 设置快照负载含实例列表（多开配置），同步维护供状态上报取实例 id
      if (
        payload &&
        typeof payload === 'object' &&
        Array.isArray((payload as { pets?: unknown }).pets)
      ) {
        const nextPets = (payload as { pets: PetInstanceConfig[] }).pets;
        petsRef.current = nextPets;
        setPets(nextPets);
      }
      // info 快照携带素材包时同步渲染层注册表（实例 packRoot 动画消费数据源）
      if (
        payload &&
        typeof payload === 'object' &&
        Array.isArray((payload as { packs?: unknown }).packs)
      ) {
        const nextPacks = (payload as { packs: PetPackView[] }).packs;
        syncPetPacks(nextPacks);
        setPacks(nextPacks);
      }
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  return { settings, settingsRef, pets, petsRef, packs };
};
