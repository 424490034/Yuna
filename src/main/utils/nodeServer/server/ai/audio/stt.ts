import { LogicFuncProps } from '../../../router';
import type { STTOptions } from '../../../../aiAudio';
import {
  transcribeVoiceFile,
  type VoiceFileTranscriptionResult,
} from '../../../../aiRuntime/ide/voice/voiceFileTranscription';
import type { VoiceAudioUsage } from '../../../../aiRuntime/ide/voice/xaiVoiceUsage';

/** 转写请求 */
export type AIAudioSTTRequest = {
  audioPath?: string;
  audioBase64?: string;
  audioFileName?: string;
} & STTOptions;

/** 转写响应 */
export type AIAudioSTTResponse = {
  text: string;
  /** 实际使用的识别引擎（前端可忽略） */
  engine?: 'local' | 'cloud' | 'dsh';
  /** 云端用量（xAI 返回计费秒数） */
  usage?: VoiceAudioUsage;
};

type AIAudioSTTProps = LogicFuncProps<AIAudioSTTResponse, AIAudioSTTRequest>;

// info AI 语音转写：本地优先，未就绪或失败时回退云端
export default async function stt(
  requestData: AIAudioSTTProps,
): Promise<AIAudioSTTResponse> {
  const { requestBody } = requestData;
  const { audioPath, audioBase64, audioFileName, ...cloudOptions } = requestBody.body;
  const result: VoiceFileTranscriptionResult = await transcribeVoiceFile({
    ...(audioPath ? { audioPath } : {}),
    ...(audioBase64 ? { audioBase64 } : {}),
    ...(audioFileName ? { audioFileName } : {}),
    ...(cloudOptions.language ? { language: cloudOptions.language } : {}),
    options: cloudOptions,
    // info 路由层与调用方共享同一份文件生命周期，存在性由解码器统一反馈
    validatePath: false,
  });
  return {
    text: result.text,
    engine: result.engine,
    ...(result.usage ? { usage: result.usage } : {}),
  };
}
