/**
 * 云端语音转写分流
 *
 * 口径：
 * - xAI 提供方走专用 /stt runner，并回传用量秒数；
 * - 其他提供方保持既有 OpenAI 兼容转写链路；
 * - 能力门控不通过时直接报错，不发起网络调用、不伪造结果。
 */

import fs from 'node:fs';
import path from 'node:path';
import { AIAudioAgent, type STTOptions } from '../../../aiAudio';
import {
  XAI_STT_MODEL_ID,
  assertVoiceCapability,
  resolveTranscriptionCapability,
  resolveXaiVoiceConfig,
  type XaiVoiceConfigInput,
} from './xaiVoiceConfig';
import { resolveAudioMimeType, transcribeXaiVoice } from './xaiSttRunner';
import type { VoiceAudioUsage } from './xaiVoiceUsage';

/** 云端转写请求 */
export interface CloudVoiceTranscriptionRequest {
  /** 音频文件路径 */
  audioPath: string;
  /** 请求显式语言 */
  language?: string;
  /** 云端转写附加参数 */
  options: STTOptions;
}

/** 云端转写结果 */
export interface CloudVoiceTranscriptionResult {
  /** 转写文本 */
  text: string;
  /** 归一化用量（xAI 返回秒数） */
  usage?: VoiceAudioUsage;
}

/** 可读取云端配置的代理形状 */
interface CloudConfigCapable {
  getVoiceCloudConfig?: () => XaiVoiceConfigInput;
}

/** 从音频代理读取云端配置（缺失方法时视为非 xAI） */
function readCloudConfig(agent: unknown): XaiVoiceConfigInput {
  const getter = (agent as CloudConfigCapable).getVoiceCloudConfig;
  if (typeof getter !== 'function') {
    return {};
  }
  return getter.call(agent);
}

/** 云端语音转写是否可用（凭据与 API 类型门控） */
export function isCloudSttAvailable(): boolean {
  const agent = AIAudioAgent.getInstance();
  const config = resolveXaiVoiceConfig(readCloudConfig(agent));
  return resolveTranscriptionCapability({
    api: config.transcriptionApi,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
  }).enabled;
}

/**
 * 转写一段云端音频
 *
 * @param request 音频路径、语言与附加参数
 * @returns 文本与可选用量
 */
export async function transcribeCloudVoice(
  request: CloudVoiceTranscriptionRequest,
): Promise<CloudVoiceTranscriptionResult> {
  const agent = AIAudioAgent.getInstance();
  const config = resolveXaiVoiceConfig(readCloudConfig(agent));
  const options: STTOptions = {
    ...request.options,
    ...(request.language ? { language: request.language } : {}),
  };
  if (!config.isXai) {
    const text = await agent.speechToText(request.audioPath, options);
    return { text };
  }

  const capability = resolveTranscriptionCapability({
    api: config.transcriptionApi,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
  });
  assertVoiceCapability(capability, 'xAI 语音转写');

  const audio = await fs.promises.readFile(request.audioPath);
  const result = await transcribeXaiVoice(
    {
      audio: new Uint8Array(audio),
      mimeType: resolveAudioMimeType(request.audioPath),
      fileName: path.basename(request.audioPath),
      language: request.language,
      prompt: request.options.prompt,
    },
    {
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      modelId: XAI_STT_MODEL_ID,
    },
  );
  return { text: result.text, usage: result.usage };
}
