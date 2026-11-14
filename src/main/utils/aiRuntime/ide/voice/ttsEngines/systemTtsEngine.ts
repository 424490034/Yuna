/**
 * 系统语音引擎适配层
 *
 * 复用既有系统朗读执行器，不改变其平台行为；调度层只通过统一接口调用。
 */

import type { TtsEngine } from './types';

/** 系统朗读参数（由入口 profile 解析后注入） */
export interface SystemSpeakParams {
  /** 系统音色（空值用系统默认） */
  voice?: string;
  /** 语速（-10 ~ 10，0 为默认） */
  rate?: number;
  /** 播放音量（0-100） */
  volume?: number;
}

/** 系统朗读执行器（可带中断能力） */
export type SystemSpeakRunner = ((
  text: string,
  params: SystemSpeakParams,
) => Promise<void>) & {
  /** 终止当前朗读进程 */
  stop?: () => void;
};

/**
 * 包装系统朗读执行器
 * @param runner 系统执行器
 * @returns 统一引擎实例
 */
export function createSystemTtsEngine(runner: SystemSpeakRunner): TtsEngine {
  return {
    /** 调用系统执行器（音色/语速/音量取自入口 profile） */
    speak(context): Promise<void> {
      return runner(context.text, {
        ...(context.profile.systemVoice ? { voice: context.profile.systemVoice } : {}),
        ...(context.profile.rate !== null ? { rate: context.profile.rate } : {}),
        volume: context.profile.volume,
      });
    },
    /** 终止系统朗读进程 */
    stop(): void {
      runner.stop?.();
    },
  };
}
