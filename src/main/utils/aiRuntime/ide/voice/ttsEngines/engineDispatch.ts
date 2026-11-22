/**
 * TTS 引擎调度
 *
 * 口径：
 * - 每段按当前设置选择引擎；
 * - Edge / 本地模型失败自动回退系统语音并记录 warn，不中断队列；
 * - 主动中断（TTS_ABORTED）不回退；
 * - stop 同时终止当前引擎（连接 / 子进程）与已加载引擎。
 */

import type {
  TtsEntryId,
  TtsVoiceParams,
  VoiceTtsEngine,
} from '../../../../../../shared/ide/voiceTtsSettings';
import {
  isTtsAbortError,
  toErrorMessage,
  type TtsEngine,
  type TtsSpeakOptions,
} from './types';

/** 非系统引擎标识 */
export type RemoteTtsEngineId = Exclude<VoiceTtsEngine, 'system'>;

/** 回退事件载荷（引擎标识 + 原始失败原因） */
export interface TtsFallbackEvent {
  /** 失败回退的引擎标识 */
  engine: RemoteTtsEngineId;
  /** 原始失败原因 */
  reason: unknown;
}

/** 调度依赖 */
export interface TtsDispatcherDeps {
  /** 解析指定入口的最终 TTS 参数（入口覆盖 > 全局） */
  resolveProfile: (entry?: TtsEntryId) => TtsVoiceParams;
  /** 系统语音引擎 */
  system: TtsEngine;
  /** 按需加载 Edge / 本地引擎 */
  loadEngine: (engine: RemoteTtsEngineId) => Promise<TtsEngine>;
  /** 失败告警 */
  warn?: (message: string, error: unknown) => void;
  /** 引擎选择日志 */
  info?: (message: string) => void;
  /** 远端引擎回退系统语音时透出（供上层提示用户） */
  onFallback?: (event: TtsFallbackEvent) => void;
}

/** 调度器 */
export interface TtsDispatcher {
  /** 朗读一段文本 */
  run(text: string, options?: TtsSpeakOptions): Promise<void>;
  /** 预合成一段文本（不播放；引擎不支持时静默跳过） */
  prepare(text: string, options?: TtsSpeakOptions): Promise<void>;
  /** 中断当前引擎 */
  stop(): void;
}

/**
 * 创建 TTS 引擎调度器
 * @param deps 调度依赖
 * @returns 调度器
 */
export function createTtsDispatcher(deps: TtsDispatcherDeps): TtsDispatcher {
  const loaded = new Map<RemoteTtsEngineId, TtsEngine>();
  let active: TtsEngine | null = null;
  let stopped = false;

  /** 获取或加载引擎 */
  const getEngine = async (engine: RemoteTtsEngineId): Promise<TtsEngine> => {
    const cached = loaded.get(engine);
    if (cached) {
      return cached;
    }
    const next = await deps.loadEngine(engine);
    loaded.set(engine, next);
    return next;
  };

  return {
    /** 按入口 profile 调度引擎并执行回退 */
    async run(text: string, options?: TtsSpeakOptions): Promise<void> {
      stopped = false;
      const profile = deps.resolveProfile(options?.entry);
      const engineId = profile.engine;
      const context = { text, profile, ...(options ? { options } : {}) };
      deps.info?.(`[tts] 使用 ${engineId} 引擎朗读（入口 ${options?.entry ?? 'global'}）`);
      if (engineId === 'system') {
        active = deps.system;
        await deps.system.speak(context);
        return;
      }
      try {
        const engine = await getEngine(engineId);
        if (stopped) {
          return;
        }
        active = engine;
        await engine.speak(context);
      } catch (error) {
        if (isTtsAbortError(error) || stopped) {
          return;
        }
        // info 远端引擎失败统一回退系统语音，由上层提示用户
        deps.warn?.(
          `[tts] ${engineId} 引擎失败，自动回退系统语音：${toErrorMessage(error)}`,
          error,
        );
        deps.onFallback?.({ engine: engineId, reason: error });
        active = deps.system;
        await deps.system.speak(context);
      }
    },
    /** 预合成一段文本：仅远端引擎支持，系统引擎直接跳过 */
    async prepare(text: string, options?: TtsSpeakOptions): Promise<void> {
      const profile = deps.resolveProfile(options?.entry);
      const engineId = profile.engine;
      if (engineId === 'system') {
        return;
      }
      try {
        const engine = await getEngine(engineId);
        if (!engine.prepare) {
          return;
        }
        await engine.prepare({ text, profile, ...(options ? { options } : {}) });
      } catch {
        // info 预合成失败静默：播放时仍会走正常合成路径
      }
    },
    /** 终止当前引擎并标记中断 */
    stop(): void {
      stopped = true;
      active?.stop();
      active = null;
      deps.system.stop();
      for (const engine of loaded.values()) {
        if (engine !== deps.system) {
          engine.stop();
        }
      }
    },
  };
}
