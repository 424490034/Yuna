/**
 * 录音预览状态：把录音分片按节奏送本地预览接口，并维护输入区临时文本。
 *
 * 预览失败或服务端判定慢解码时自动停用，不影响最终转写与提交。
 */

import { useCallback, useRef, useState } from 'react';
import type { SttLanguage } from '../../../../../../../shared/ide/sttSettings';
import { useSttPreview } from '../apis/voice';
import {
  createVoicePreviewStream,
  type VoicePreviewStream,
} from '../utils/voicePreviewStream';

/** 预览 hook 依赖 */
export interface UseVoicePreviewParams {
  /** 读取最新识别语言 */
  getLanguage: () => SttLanguage;
}

/** 预览控制器 */
export interface VoicePreviewController {
  /** 当前预览文本 */
  preview: string;
  /** 开始录音时绑定会话 */
  begin: (sessionId: string) => void;
  /** 推送累计音频 */
  pushAudio: (blob: Blob) => void;
  /** 释放预览流并清空文本 */
  dispose: () => void;
}

/** 录音预览状态 */
export function useVoicePreview({
  getLanguage,
}: UseVoicePreviewParams): VoicePreviewController {
  const [, sendPreview] = useSttPreview();
  const [preview, setPreview] = useState('');
  /** 预览流实例 */
  const streamRef = useRef<VoicePreviewStream | null>(null);
  /** 请求函数镜像（避免依赖变化重启预览） */
  const sendRef = useRef(sendPreview);
  sendRef.current = sendPreview;
  /** 语言读取镜像 */
  const languageRef = useRef(getLanguage);
  languageRef.current = getLanguage;

  /** 释放预览流并清空文本 */
  const dispose = useCallback((): void => {
    streamRef.current?.dispose();
    streamRef.current = null;
    setPreview('');
  }, []);

  /** 开始录音时绑定会话 */
  const begin = useCallback(
    (sessionId: string): void => {
      dispose();
      streamRef.current = createVoicePreviewStream({
        sessionId,
        getLanguage: () => languageRef.current(),
        send: (config) => sendRef.current(config),
        onText: (text) => setPreview(text),
      });
    },
    [dispose],
  );

  /** 推送累计音频 */
  const pushAudio = useCallback((blob: Blob): void => {
    void streamRef.current?.push(blob);
  }, []);

  return { preview, begin, pushAudio, dispose };
}
