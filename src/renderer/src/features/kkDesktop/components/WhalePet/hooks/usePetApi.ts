/**
 * usePetApi — 渲染层等价驱动的桌宠能力 hook（进程内调用，零网络）。
 *
 * IDE 其他 feature 需要驱动桌宠时使用本 hook：内部从进程内登记表取门面，
 * 与对外 HTTP 通道（say/anim/position/throw/sleep/wake/state）语义一致。
 * 桌宠窗未打开时 available=false，调用方据此提示或跳过，不制造假成功。
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  getPetApiFacade,
  registerPetApiFacade,
  type PetApiFacade,
  type PetApiPetState,
  type PetApiPositionMode,
  type PetApiSayOptions,
} from './petApiHub';

export type { PetApiSayOptions, PetApiPetState, PetApiPositionMode, PetApiFacade };

/** 订阅者集合（登记表变化时唤醒，驱动 useSyncExternalStore 重算可用态） */
const listeners = new Set<() => void>();

/** 登记能力并唤醒订阅者（桌宠根组件挂载时调用） */
export const publishPetApiFacade = (next: PetApiFacade | null): void => {
  registerPetApiFacade(next);
  for (const notify of listeners) {
    notify();
  }
};

/** 订阅登记表变化 */
const subscribe = (notify: () => void): (() => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};

/** 读取可用态快照（true=桌宠窗已挂载能力门面） */
const getSnapshot = (): boolean => getPetApiFacade() !== null;

/** usePetApi 返回值 */
export interface PetApiController {
  /** 桌宠能力是否可用（桌宠窗未打开时为 false） */
  available: boolean;
  /** 主实例说话 */
  say: (options: PetApiSayOptions) => boolean;
  /** 定向实例说话 */
  sayAt: (petId: string, options: PetApiSayOptions) => boolean;
  /** 清理气泡 */
  clearBubble: (petId: string) => boolean;
  /** 播放动画 */
  anim: (petId: string, name: string, url?: string) => boolean;
  /** 读播放状态 */
  playback: (petId: string) => ReturnType<PetApiFacade['playback']>;
  /** 移动（归一化坐标） */
  position: (
    petId: string,
    x: number,
    y: number,
    mode?: PetApiPositionMode,
  ) => { x: number; y: number } | null;
  /** 抛掷 */
  throw: (petId: string, angle: number, power: number) => boolean;
  /** 睡下 */
  sleep: (petId: string) => boolean;
  /** 叫醒 */
  wake: (petId: string) => boolean;
  /** 读全部实例状态（未挂载返回空数组） */
  readState: () => PetApiPetState[];
  /** 刷新余额 */
  refreshBalance: (petId: string) => boolean;
}

/**
 * 渲染层桌宠驱动 hook
 * @returns 等价于对外 HTTP 通道的驱动方法（未挂载时返回安全空态）
 */
export const usePetApi = (): PetApiController => {
  /** 可用态（登记表变化时自动重算） */
  const available = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  /** 主实例说话（petId 缺省 main） */
  const say = useCallback((options: PetApiSayOptions): boolean => {
    const current = getPetApiFacade();
    current?.say(options);
    return current !== null;
  }, []);

  /** 定向实例说话 */
  const sayAt = useCallback((petId: string, options: PetApiSayOptions): boolean => {
    const current = getPetApiFacade();
    current?.sayAt(petId, options);
    return current !== null;
  }, []);

  /** 清理气泡 */
  const clearBubble = useCallback((petId: string): boolean => {
    const current = getPetApiFacade();
    current?.clearBubble(petId);
    return current !== null;
  }, []);

  /** 播放动画 */
  const anim = useCallback(
    (petId: string, name: string, url?: string): boolean =>
      getPetApiFacade()?.anim(petId, name, url) ?? false,
    [],
  );

  /** 读播放状态 */
  const playback = useCallback(
    (petId: string): ReturnType<PetApiFacade['playback']> =>
      getPetApiFacade()?.playback(petId) ?? null,
    [],
  );

  /** 移动（归一化坐标，缺省 direct） */
  const position = useCallback(
    (petId: string, x: number, y: number, mode: PetApiPositionMode = 'direct') =>
      getPetApiFacade()?.position(petId, x, y, mode) ?? null,
    [],
  );

  /** 抛掷 */
  const throwPet = useCallback(
    (petId: string, angle: number, power: number): boolean =>
      getPetApiFacade()?.throw(petId, angle, power) ?? false,
    [],
  );

  /** 睡下 */
  const sleep = useCallback(
    (petId: string): boolean => getPetApiFacade()?.sleep(petId) ?? false,
    [],
  );

  /** 叫醒 */
  const wake = useCallback((petId: string): boolean => {
    const current = getPetApiFacade();
    current?.wake(petId);
    return current !== null;
  }, []);

  /** 读全部实例状态 */
  const readState = useCallback(
    (): PetApiPetState[] => getPetApiFacade()?.readState() ?? [],
    [],
  );

  /** 刷新余额 */
  const refreshBalance = useCallback((petId: string): boolean => {
    const current = getPetApiFacade();
    current?.refreshBalance(petId);
    return current !== null;
  }, []);

  return useMemo(
    () => ({
      available,
      say,
      sayAt,
      clearBubble,
      anim,
      playback,
      position,
      throw: throwPet,
      sleep,
      wake,
      readState,
      refreshBalance,
    }),
    [
      available,
      say,
      sayAt,
      clearBubble,
      anim,
      playback,
      position,
      throwPet,
      sleep,
      wake,
      readState,
      refreshBalance,
    ],
  );
};
