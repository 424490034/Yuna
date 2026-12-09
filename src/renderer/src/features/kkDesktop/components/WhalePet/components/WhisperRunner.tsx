/**
 * WhisperRunner — 单实例碎碎念执行器（不产出 DOM，仅向调度器注册控制器）。
 *
 * 每个可见实例挂一个执行器，复用 usePetWhisper 的生成/演出/念出链路；
 * 周期与先后顺序由外部固定拍调度器统一驱动。
 */
import { useCallback, useEffect } from 'react';
import type { MutableRefObject } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import type { PetAnimations } from '../consts/animationConfig';
import {
  usePetWhisper,
  type PetWhisperController,
  type PetWhisperMeme,
} from '../hooks/usePetWhisper';

/** 执行器入参 */
export interface WhisperRunnerProps {
  /** 实例 id */
  petId: string;
  /** 设置快照与引用 */
  settings: PetSettings;
  settingsRef: MutableRefObject<PetSettings>;
  /** 解析后的念出音量（0-100） */
  voiceVolume?: number;
  /** 实例素材包动画清单（碎碎念演出池按包选择） */
  animations?: PetAnimations | null;
  /** 碎碎念配图候选池 */
  memes?: PetWhisperMeme[];
  /** pack 级人设（实例级提示词在执行器内优先） */
  persona: string;
  /** 当下环境行（城市/天气；可空） */
  envLine: string;
  /** 逐实例睡眠判定 */
  isSleeping: (petId: string) => boolean;
  /** 逐实例占用锁判定 */
  isLocked: (petId: string) => boolean;
  /** 气泡出口（按 petId 路由） */
  onSay: (petId: string, text: string) => void;
  /** 演出动画出口（按 petId 路由） */
  playAnimation: (petId: string, name: string) => void;
  /** 控制器注册/注销回调 */
  onRegister: (petId: string, controller: PetWhisperController | null) => void;
}

/** 单实例碎碎念执行器 */
export const WhisperRunner = (props: WhisperRunnerProps): null => {
  const {
    petId,
    settings,
    settingsRef,
    voiceVolume,
    animations,
    memes,
    persona,
    envLine,
    isSleeping,
    isLocked,
    onSay,
    playAnimation,
    onRegister,
  } = props;
  /** 绑定实例后的睡眠判定（引用稳定） */
  const checkSleeping = useCallback(() => isSleeping(petId), [isSleeping, petId]);
  /** 绑定实例后的锁占用判定（引用稳定） */
  const checkLocked = useCallback(() => isLocked(petId), [isLocked, petId]);
  /** 绑定实例后的气泡出口（引用稳定） */
  const say = useCallback((text: string) => onSay(petId, text), [onSay, petId]);
  /** 绑定实例后的动画出口（引用稳定） */
  const play = useCallback((name: string) => playAnimation(petId, name), [playAnimation, petId]);
  /** 实例碎碎念控制器（生成/演出/念出） */
  const controller = usePetWhisper({
    petId,
    settings,
    settingsRef,
    voiceVolume,
    animations,
    memes,
    persona,
    envLine,
    isSleeping: checkSleeping,
    isLocked: checkLocked,
    onSay: say,
    playAnimation: play,
  });

  /** 注册控制器供调度器与对外 API 取用（卸载注销） */
  useEffect(() => {
    onRegister(petId, controller);
    return () => {
      onRegister(petId, null);
    };
  }, [petId, controller, onRegister]);

  return null;
};
