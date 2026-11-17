/**
 * 录音预览流：按节奏把累计音频送往本地预览接口，并把慢预览自动降级。
 *
 * 口径：
 * - 同一时刻最多一个预览请求在途，避免慢解码堆积；
 * - 源端按节奏节流，慢解码由服务端返回 throttled 后彻底停用；
 * - 预览只更新输入区临时文本，不参与最终提交。
 */

import {
  resolveSttLanguageCode,
  type SttLanguage,
} from '../../../../../../../shared/ide/sttSettings';
import type {
  SttPreviewRequest,
  SttPreviewResponse,
} from '../../../../../../../shared/ide/sttPreview';
import { readBlobAsBase64 } from './voiceConversationSupport';

/** 预览请求发送器 */
export type VoicePreviewSender = (config: {
  data: SttPreviewRequest;
}) => Promise<{ data?: SttPreviewResponse }>;

/** 预览流依赖 */
export interface VoicePreviewStreamDeps {
  /** 录音会话 id */
  sessionId: string;
  /** 读取最新识别语言 */
  getLanguage: () => SttLanguage;
  /** 预览请求发送器 */
  send: VoicePreviewSender;
  /** 预览文本回调 */
  onText: (text: string) => void;
  /** 预览节奏（毫秒），缺省 700 */
  intervalMs?: number;
  /** 当前时间（测试注入） */
  now?: () => number;
  /** 音频读取（测试注入） */
  readBase64?: (blob: Blob) => Promise<string>;
}

/** 预览流控制器 */
export interface VoicePreviewStream {
  /** 推送一段累计音频（自动节流） */
  push: (blob: Blob) => Promise<void>;
  /** 释放预览流（不再发送、不再回调） */
  dispose: () => void;
  /** 是否已停用预览 */
  readonly disabled: boolean;
}

/** 默认预览节奏 */
const DEFAULT_PREVIEW_INTERVAL_MS = 700;

/**
 * 创建录音预览流
 *
 * @param deps 预览依赖
 * @returns 预览流控制器
 */
export function createVoicePreviewStream(
  deps: VoicePreviewStreamDeps,
): VoicePreviewStream {
  const intervalMs = Math.max(50, Math.round(deps.intervalMs ?? DEFAULT_PREVIEW_INTERVAL_MS));
  const now = deps.now ?? Date.now;
  const readBase64 = deps.readBase64 ?? readBlobAsBase64;
  /** 上次发送时间 */
  let lastSentAt = Number.NEGATIVE_INFINITY;
  /** 是否有请求在途 */
  let inFlight = false;
  /** 是否已释放 */
  let disposed = false;
  /** 是否已停用 */
  let disabled = false;

  return {
    /** 推送一段累计音频 */
    async push(blob: Blob): Promise<void> {
      if (disposed || disabled || inFlight) {
        return;
      }
      const current = now();
      if (current - lastSentAt < intervalMs) {
        return;
      }
      lastSentAt = current;
      inFlight = true;
      try {
        const audioBase64 = await readBase64(blob);
        if (disposed || disabled) {
          return;
        }
        const language = resolveSttLanguageCode(deps.getLanguage());
        const response = await deps.send({
          data: {
            sessionId: deps.sessionId,
            audioBase64,
            audioFileName: 'voice-preview.webm',
            ...(language ? { language } : {}),
          },
        });
        if (disposed) {
          return;
        }
        const data = response.data;
        if (!data) {
          disabled = true;
          return;
        }
        const text = (data.text ?? '').trim();
        if (text) {
          deps.onText(text);
        }
        if (data.status !== 'ok') {
          disabled = true;
        }
      } catch {
        // info 预览失败静默停用，最终转写仍走正式链路
        disabled = true;
      } finally {
        inFlight = false;
      }
    },
    /** 释放预览流 */
    dispose(): void {
      disposed = true;
    },
    /** 是否已停用预览 */
    get disabled(): boolean {
      return disabled;
    },
  };
}
