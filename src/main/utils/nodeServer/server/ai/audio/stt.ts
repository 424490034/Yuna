import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { LogicFuncProps } from '../../../router';
import { AIAudioAgent } from '../../../../aiAudio';
import type { STTOptions } from '../../../../aiAudio';
import { aiLogger } from '../../../../logger';
import { CACHE_PATH } from '../../../../../config/folderAssets';
import {
  resolveVoiceSttLanguageCode,
  resolveVoiceSttSettings,
  type VoiceSttLanguage,
} from '../../../../aiRuntime/ide/voice/voiceSettingsCore';
import {
  isLocalSttAvailable,
  transcribeWithLocalStt,
  LocalSttError,
} from '../../../../aiRuntime/ide/voice/localSttRuntime';

export type AIAudioSTTRequest = {
  audioPath?: string;
  audioBase64?: string;
  audioFileName?: string;
} & STTOptions;

export type AIAudioSTTResponse = {
  text: string;
  /** 实际使用的识别引擎（前端可忽略） */
  engine?: 'local' | 'cloud';
};

type AIAudioSTTProps = LogicFuncProps<AIAudioSTTResponse, AIAudioSTTRequest>;

/** 解析最终识别语言：请求显式语言优先，其次设置项 */
function resolveRequestLanguage(
  requestLanguage: string | undefined,
  settingsLanguage: VoiceSttLanguage,
): string | undefined {
  const explicit = (requestLanguage ?? '').trim();
  if (explicit) {
    return explicit;
  }
  return resolveVoiceSttLanguageCode(settingsLanguage);
}

// info AI 语音转写：本地优先，未就绪或运行时失败回退云端
export default async function (requestData: AIAudioSTTProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { audioPath, audioBase64, audioFileName, ...options } = body;
  let resolvedAudioPath = audioPath;
  let tempAudioPath: string | undefined;

  if (!resolvedAudioPath && audioBase64) {
    const base64Payload = audioBase64.startsWith('data:')
      ? (audioBase64.split(',')[1] ?? '')
      : audioBase64;
    const ext = audioFileName ? path.extname(audioFileName) : '';
    const safeExt = ext || '.webm';
    tempAudioPath = path.join(CACHE_PATH, `ai-stt-${randomUUID()}${safeExt}`);
    await fs.promises.writeFile(
      tempAudioPath,
      Buffer.from(base64Payload, 'base64'),
    );
    resolvedAudioPath = tempAudioPath;
  }

  if (!resolvedAudioPath) {
    throw new Error('缺少音频路径或音频数据');
  }

  const settings = resolveVoiceSttSettings();
  const tier = settings.sttLocalModel;
  const language = resolveRequestLanguage(options.language, settings.sttLanguage);
  let engine: 'local' | 'cloud' = 'cloud';
  let text = '';

  try {
    if (settings.sttEngine === 'local') {
      if (isLocalSttAvailable(tier)) {
        try {
          text = await transcribeWithLocalStt(resolvedAudioPath, { tier, language });
          engine = 'local';
        } catch (error) {
          if (error instanceof LocalSttError && error.code === 'LOCAL_STT_NOT_READY') {
            aiLogger.info('[AIAudioSTT] 本地模型未就绪，回退云端');
          } else {
            aiLogger.warn('[AIAudioSTT] 本地转写失败，回退云端', error);
          }
        }
      } else {
        aiLogger.info('[AIAudioSTT] 本地模型不可用，回退云端');
      }
    }

    if (engine !== 'local') {
      aiLogger.info('[AIAudioSTT] 使用云端 API 进行语音转写');
      const cloudOptions: STTOptions = {
        ...options,
        ...(language ? { language } : {}),
      };
      text = await AIAudioAgent.getInstance().speechToText(
        resolvedAudioPath,
        cloudOptions,
      );
    }
  } finally {
    if (tempAudioPath) {
      try {
        await fs.promises.unlink(tempAudioPath);
      } catch {
        // info 临时文件已被清理
      }
    }
  }

  return {
    text,
    engine,
  };
}
