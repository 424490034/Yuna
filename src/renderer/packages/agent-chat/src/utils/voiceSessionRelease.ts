/**
 * 语音会话资源释放：取消在途转写、停止预览、释放麦克风并回收端点会话。
 *
 * 取消与组件卸载共用同一套释放顺序，避免两处逻辑漂移。
 */

import type { VoiceEndpointRunner } from './voiceStopFlow';
import type { VoiceCapture } from './voiceAudioCapture';

/** 释放所需资源 */
export interface VoiceSessionResources {
  /** 读取当前录音采集器 */
  getCapture: () => VoiceCapture | null;
  /** 清空采集器引用 */
  clearCapture: () => void;
  /** 读取端点会话 id */
  getSessionId: () => string;
  /** 清空端点会话 id */
  clearSessionId: () => void;
  /** 中止在途转写 */
  cancelTranscribe: () => void;
  /** 释放录音预览 */
  disposePreview: () => void;
  /** 端点检测调用 */
  pushEndpoint: VoiceEndpointRunner;
}

/**
 * 释放一次语音会话的全部资源
 *
 * @param resources 资源访问器
 */
export function releaseVoiceSession(resources: VoiceSessionResources): void {
  resources.cancelTranscribe();
  resources.disposePreview();
  const capture = resources.getCapture();
  resources.clearCapture();
  capture?.cancel();
  const sessionId = resources.getSessionId();
  resources.clearSessionId();
  if (sessionId) {
    void resources
      .pushEndpoint({ data: { action: 'cancel', sessionId } })
      .catch(() => undefined);
  }
}
