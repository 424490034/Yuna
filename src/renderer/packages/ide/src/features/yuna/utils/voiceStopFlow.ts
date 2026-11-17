/**
 * 语音停止流程：录音收尾 → 端点会话回收 → 转写 → 按策略提交 / 填入草稿 / 丢弃。
 *
 * 从状态机 hook 中拆出，保持 hook 体量可控；流程只依赖注入的调用与回调，
 * 便于单测覆盖取消、失败回退与重复提交等边界。
 */

import {
  STT_MIN_UTTERANCE_MS,
  STT_MIN_UTTERANCE_RMS,
  decideSttUtterance,
  type SttSubmitTrigger,
} from '../../../../../../../shared/ide/sttSubmitTrigger';
import {
  resolveSttLanguageCode,
  type SttLanguage,
} from '../../../../../../../shared/ide/sttSettings';
import type {
  SttEndpointRequest,
  SttEndpointResponse,
  SttTranscribeBody,
  SttTranscribeResponse,
} from '../apis/voice';
import type { VoiceCapture } from './voiceAudioCapture';
import {
  mapTranscribeError,
  readBlobAsBase64,
  type VoiceConversationError,
  type VoiceConversationStatus,
} from './voiceConversationSupport';

/** 端点检测调用 */
export type VoiceEndpointRunner = (config: {
  data: SttEndpointRequest;
}) => Promise<{ data?: SttEndpointResponse }>;

/** 转写调用 */
export type VoiceTranscribeRunner = (config: {
  data: SttTranscribeBody;
}) => Promise<{ data?: SttTranscribeResponse }>;

/** 停止流程依赖 */
export interface VoiceStopFlowParams {
  /** 当前录音采集器 */
  capture: VoiceCapture;
  /** 端点会话 id（空串表示未建立） */
  sessionId: string;
  /** 读取最新识别语言 */
  getLanguage: () => SttLanguage;
  /** 读取最新提交策略 */
  getSubmitTrigger: () => SttSubmitTrigger;
  /** 当前录音令牌是否仍有效（取消后为 false） */
  isCurrent: () => boolean;
  /** 等待端点推送串行链清空 */
  waitEndpointTail: () => Promise<void>;
  /** 端点检测调用 */
  pushEndpoint: VoiceEndpointRunner;
  /** 转写调用 */
  transcribe: VoiceTranscribeRunner;
  /** 策略判定为提交时的回调 */
  onTranscript: (text: string) => void | Promise<void>;
  /** 策略判定为填入草稿时的回调 */
  onInsert: (text: string) => void | Promise<void>;
  /** 更新错误提示 */
  setError: (error: VoiceConversationError) => void;
  /** 更新状态 */
  updateStatus: (status: VoiceConversationStatus) => void;
}

/** 执行一次停止流程（重入保护与收尾由调用方负责） */
export async function runVoiceStopFlow(params: VoiceStopFlowParams): Promise<void> {
  const { capture, sessionId, isCurrent, pushEndpoint, transcribe, setError, updateStatus } = params;
  updateStatus('transcribing');
  try {
    /** 录音期间累计的时长与最大能量 */
    const durationMs = capture.getElapsedMs();
    const maxRms = capture.getMaxEnergy();
    // info 过短或全程无能量视为噪声，直接丢弃且不发起转写
    if (durationMs < STT_MIN_UTTERANCE_MS || maxRms < STT_MIN_UTTERANCE_RMS) {
      capture.cancel();
      if (sessionId) {
        void pushEndpoint({ data: { action: 'cancel', sessionId } }).catch(() => undefined);
      }
      setError({ key: 'app.voiceErrEmpty' });
      return;
    }
    const blob = await capture.stop();
    if (!isCurrent()) {
      return;
    }
    if (sessionId) {
      await params.waitEndpointTail();
      try {
        await pushEndpoint({ data: { action: 'finish', sessionId } });
      } catch {
        // info 端点会话回收失败不阻断转写
      }
      if (!isCurrent()) {
        return;
      }
    }
    if (blob.size === 0) {
      setError({ key: 'app.voiceErrEmpty' });
      return;
    }
    const audioBase64 = await readBlobAsBase64(blob);
    if (!isCurrent()) {
      return;
    }
    const languageCode = resolveSttLanguageCode(params.getLanguage());
    let text = '';
    try {
      const response = await transcribe({
        data: {
          audioBase64,
          audioFileName: 'voice.webm',
          ...(languageCode ? { language: languageCode } : {}),
        },
      });
      text = (response.data?.text ?? '').trim();
    } catch (transcribeError) {
      if (isCurrent()) {
        setError(mapTranscribeError(transcribeError));
      }
      return;
    }
    if (!isCurrent()) {
      return;
    }
    if (!text) {
      setError({ key: 'app.voiceErrEmpty' });
      return;
    }
    /** 综合静音、最短时长与策略的最终处理结果 */
    const decision = decideSttUtterance({
      text,
      trigger: params.getSubmitTrigger(),
      durationMs,
      maxRms,
    });
    if (decision.outcome === 'discard') {
      setError({ key: 'app.voiceErrEmpty' });
      return;
    }
    if (decision.outcome === 'insert') {
      try {
        await params.onInsert(decision.text);
      } catch {
        if (isCurrent()) {
          setError({ key: 'app.voiceErrInsert' });
        }
      }
      return;
    }
    updateStatus('sending');
    try {
      await params.onTranscript(decision.text);
    } catch {
      // info 取消后不再回填，避免迟到的提交失败凭空插入草稿
      if (!isCurrent()) {
        return;
      }
      setError({ key: 'app.voiceErrSubmit' });
      try {
        await params.onInsert(decision.text);
      } catch {
        // info 草稿回填失败仅保留错误提示
      }
    }
  } catch {
    if (isCurrent()) {
      setError({ key: 'app.voiceErrTranscribe' });
    }
  }
}
