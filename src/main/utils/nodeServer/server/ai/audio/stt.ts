import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { LogicFuncProps } from '../../../router';
import { AIAudioAgent, STTOptions } from '../../../../aiAudio';
import { aiLogger } from '../../../../logger';
import { CACHE_PATH } from '../../../../../config/folderAssets';

export type AIAudioSTTRequest = {
  audioPath?: string;
  audioBase64?: string;
  audioFileName?: string;
} & STTOptions;

export type AIAudioSTTResponse = {
  text: string;
};

type AIAudioSTTProps = LogicFuncProps<AIAudioSTTResponse, AIAudioSTTRequest>;

// info AI 语音转写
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

  let text: string;

  try {
    aiLogger.info('[AIAudioSTT] 使用云端 API 进行语音转写');
    text = await AIAudioAgent.getInstance().speechToText(
      resolvedAudioPath,
      options,
    );
  } finally {
    if (tempAudioPath) {
      try {
        await fs.promises.unlink(tempAudioPath);
      } catch { /* noop */ }
    }
  }

  return {
    text,
  };
}
