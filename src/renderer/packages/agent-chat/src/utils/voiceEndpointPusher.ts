/**
 * 端点能量推送串行器：保证能量帧按序到达，语音结束事件触发一次自动停止。
 */

import type { VoiceEndpointRunner } from './voiceStopFlow';

/** 推送器依赖 */
export interface VoiceEndpointPusherDeps {
  /** 端点检测调用 */
  push: VoiceEndpointRunner;
  /** 读取当前端点会话 id */
  getSessionId: () => string;
  /** 语音结束回调 */
  onSpeechEnd: () => void;
}

/** 推送器 */
export interface VoiceEndpointPusher {
  /** 推送一批能量帧（内部串行） */
  pushEnergies: (energies: number[]) => void;
  /** 等待已排队推送全部完成 */
  readonly tail: Promise<void>;
}

/**
 * 创建端点能量推送串行器
 *
 * @param deps 推送依赖
 * @returns 推送器
 */
export function createVoiceEndpointPusher(
  deps: VoiceEndpointPusherDeps,
): VoiceEndpointPusher {
  /** 推送串行链 */
  let tail: Promise<void> = Promise.resolve();
  return {
    /** 推送一批能量帧 */
    pushEnergies(energies: number[]): void {
      const sessionId = deps.getSessionId();
      if (!sessionId) {
        return;
      }
      tail = tail
        .then(async () => {
          const response = await deps.push({
            data: { action: 'push', sessionId, energies },
          });
          for (const event of response.data?.events ?? []) {
            if (event.type === 'speech-end') {
              deps.onSpeechEnd();
            }
          }
        })
        .catch(() => undefined);
    },
    /** 等待已排队推送全部完成 */
    get tail(): Promise<void> {
      return tail;
    },
  };
}
