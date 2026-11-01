/**
 * 系统语音引擎适配层
 *
 * 复用既有系统朗读执行器，不改变其平台行为；调度层只通过统一接口调用。
 */

import type { TtsEngine, TtsSpeakOptions } from './types';

/** 系统朗读执行器（可带中断能力） */
export type SystemSpeakRunner = ((
  text: string,
  options?: TtsSpeakOptions,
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
    /** 调用系统执行器 */
    speak(context): Promise<void> {
      return runner(context.text, context.options);
    },
    /** 终止系统朗读进程 */
    stop(): void {
      runner.stop?.();
    },
  };
}
