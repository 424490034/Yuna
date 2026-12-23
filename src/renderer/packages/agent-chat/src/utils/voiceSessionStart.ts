/**
 * 语音开始会话：端点会话 → 麦克风申请 → 录音态切换。
 *
 * 申请失败或被取消时统一回收麦克风、预览与端点会话，并给出可读错误。
 */

import {
  ENDPOINT_OPTIONS,
  mapMediaError,
  type VoiceConversationError,
  type VoiceConversationStatus,
} from './voiceConversationSupport';
import type { VoiceCapture } from './voiceAudioCapture';
import type { VoiceEndpointRunner } from './voiceStopFlow';

/** 开始会话依赖 */
export interface VoiceSessionStartParams {
  /** 录音采集器 */
  capture: VoiceCapture;
  /** 端点会话 id */
  sessionId: string;
  /** 语音参数 */
  callbacks: VoiceSessionStartCallbacks;
  /** 录音令牌是否仍有效 */
  isCurrent: () => boolean;
}

/** 开始会话回调 */
export interface VoiceSessionStartCallbacks {
  /** 端点检测调用 */
  pushEndpoint: VoiceEndpointRunner;
  /** 批量能量推送 */
  pushEnergies: (energies: number[]) => void;
  /** 绑定预览会话 */
  beginPreview: (sessionId: string) => void;
  /** 推送预览音频 */
  pushPreviewAudio: (blob: Blob) => void;
  /** 释放预览 */
  disposePreview: () => void;
  /** 放弃时清空采集器与会话引用 */
  clearSessionRefs: () => void;
  /** 错误提示 */
  setError: (error: VoiceConversationError) => void;
  /** 状态更新 */
  updateStatus: (status: VoiceConversationStatus) => void;
}

/** 回收端点会话（失败不阻断） */
function cancelEndpoint(
  pushEndpoint: VoiceEndpointRunner,
  sessionId: string,
): void {
  void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => undefined);
}

/**
 * 执行一次开始会话
 *
 * @param params 开始依赖
 */
export async function runVoiceSessionStart(
  params: VoiceSessionStartParams,
): Promise<void> {
  const { capture, sessionId, callbacks, isCurrent } = params;
  callbacks.beginPreview(sessionId);
  try {
    await callbacks.pushEndpoint({
      data: { action: 'start', sessionId, options: ENDPOINT_OPTIONS },
    });
  } catch {
    // info 端点检测不可用不影响手动录音
  }
  try {
    await capture.start({
      onEnergies: callbacks.pushEnergies,
      onAudioChunk: (blob) => callbacks.pushPreviewAudio(blob),
    });
  } catch (mediaError) {
    capture.cancel();
    callbacks.disposePreview();
    callbacks.clearSessionRefs();
    cancelEndpoint(callbacks.pushEndpoint, sessionId);
    callbacks.setError(mapMediaError(mediaError));
    callbacks.updateStatus('idle');
    return;
  }
  // info 申请期间被取消或卸载：立即释放已打开的麦克风
  if (!isCurrent()) {
    capture.cancel();
    callbacks.disposePreview();
    callbacks.clearSessionRefs();
    cancelEndpoint(callbacks.pushEndpoint, sessionId);
    callbacks.updateStatus('idle');
    return;
  }
  callbacks.updateStatus('recording');
}
