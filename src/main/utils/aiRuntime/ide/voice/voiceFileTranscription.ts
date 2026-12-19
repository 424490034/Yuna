/**
 * 语音文件转写服务
 *
 * 口径：
 * - 统一承接录音文件、工作区音频文件与 base64 音频的转写请求；
 * - 本地模型就绪时优先本地，未就绪或失败时回退云端；
 * - 入参缺失、文件不可读与格式不支持给出可直接照做的中文提示。
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { STTOptions } from '../../../aiAudio';
import { aiLogger } from '../../../logger';
import { CACHE_PATH } from '../../../../config/folderAssets';
import {
  resolveVoiceSttLanguageCode,
  resolveVoiceSttSettings,
  type VoiceSttLanguage,
} from './voiceSettingsCore';
import {
  isLocalSttAvailable,
  LocalSttError,
  transcribeWithLocalStt,
} from './localSttRuntime';
import { isDshSttEngine } from './voiceSettingsCore';
import { transcribeWithDshStt } from '../plugins/cordis/services/dshSpeechService';
import { voiceTranscriptionScheduler } from './voiceTranscriptionScheduler';
import { transcribeCloudVoice } from './voiceCloudTranscription';
import { VoiceCapabilityError } from './xaiVoiceConfig';
import { XaiVoiceError } from './xaiVoiceErrors';
import {
  VoiceTranscriptionError,
  describeVoiceTranscriptionError,
  type VoiceTranscriptionErrorCode,
} from './voiceTranscriptionError';
import type { VoiceAudioUsage } from './xaiVoiceUsage';

export {
  VoiceTranscriptionError,
  describeVoiceTranscriptionError,
  type VoiceTranscriptionErrorCode,
};

/** 转写请求 */
export interface VoiceFileTranscriptionInput {
  /** 音频文件绝对路径 */
  audioPath?: string;
  /** 音频 base64（不含 data: 前缀） */
  audioBase64?: string;
  /** base64 音频文件名（决定临时文件扩展名） */
  audioFileName?: string;
  /** 显式语言（优先于设置项） */
  language?: string;
  /** 云端转写附加参数 */
  options?: STTOptions;
  /** 是否校验音频路径存在（缺省校验） */
  validatePath?: boolean;
}

/** 转写结果 */
export interface VoiceFileTranscriptionResult {
  /** 转写文本 */
  text: string;
  /** 实际使用的识别引擎 */
  engine: 'local' | 'cloud' | 'dsh';
  /** 云端用量（xAI 返回计费秒数） */
  usage?: VoiceAudioUsage;
}

/** 允许转写的音频扩展名 */
const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.webm',
  '.wav',
  '.mp3',
  '.m4a',
  '.m4b',
  '.ogg',
  '.oga',
  '.opus',
  '.flac',
  '.aac',
  '.amr',
  '.wma',
]);

/** 解析请求语言：显式语言优先，其次设置项 */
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

/** 校验音频路径存在且格式受支持 */
function assertReadableAudioPath(audioPath: string): void {
  const ext = path.extname(audioPath).toLowerCase();
  if (ext && !SUPPORTED_AUDIO_EXTENSIONS.has(ext)) {
    throw new VoiceTranscriptionError(
      'unsupported-format',
      `不支持的音频格式：${ext}。请改用 wav、mp3、m4a、webm 等常见格式后重试。`,
    );
  }
  let stats: fs.Stats;
  try {
    stats = fs.statSync(audioPath);
  } catch {
    throw new VoiceTranscriptionError(
      'audio-not-found',
      `音频文件不存在或不可读：${audioPath}。请确认路径后重试。`,
    );
  }
  if (!stats.isFile()) {
    throw new VoiceTranscriptionError(
      'audio-not-found',
      `音频路径不是文件：${audioPath}。请选择具体音频文件后重试。`,
    );
  }
}

/** 把 base64 音频写入临时文件 */
async function writeBase64Audio(
  audioBase64: string,
  audioFileName: string | undefined,
): Promise<string> {
  const payload = audioBase64.startsWith('data:')
    ? (audioBase64.split(',')[1] ?? '')
    : audioBase64;
  const ext = audioFileName ? path.extname(audioFileName).toLowerCase() : '';
  const safeExt = ext && SUPPORTED_AUDIO_EXTENSIONS.has(ext) ? ext : '.webm';
  const tempPath = path.join(CACHE_PATH, `ai-stt-${randomUUID()}${safeExt}`);
  try {
    await fs.promises.writeFile(tempPath, Buffer.from(payload, 'base64'));
  } catch (error) {
    throw new VoiceTranscriptionError(
      'audio-write-failed',
      `音频数据写入失败：${error instanceof Error ? error.message : String(error)}。请重新录制或重新选择文件后重试。`,
    );
  }
  return tempPath;
}

/** 本地优先、云端兜底地转写音频 */
async function runTranscription(
  audioPath: string,
  language: string | undefined,
  options: STTOptions,
): Promise<VoiceFileTranscriptionResult> {
  const settings = resolveVoiceSttSettings();
  const tier = settings.sttLocalModel;
  // info dsh 引擎：dsh 官方 SenseVoice 模型（speechToText 服务下载），失败回落云端不静默换引擎
  if (isDshSttEngine(settings)) {
    try {
      const text = await transcribeWithDshStt(audioPath);
      return { text, engine: 'dsh' };
    } catch (error) {
      aiLogger.warn('[voiceTranscription] dsh 引擎转写失败，回退云端', error);
    }
  }
  if (settings.sttEngine === 'local') {
    if (!isLocalSttAvailable(tier)) {
      aiLogger.info('[voiceTranscription] 本地模型不可用，回退云端');
    } else {
      try {
        // info 最终转写走高优先级队列：优先于预览，且不做预览滑窗截断
        const text = await voiceTranscriptionScheduler.run(
          { priority: 'final' },
          () => transcribeWithLocalStt(audioPath, { tier, language }),
        );
        return { text, engine: 'local' };
      } catch (error) {
        if (error instanceof LocalSttError && error.code === 'LOCAL_STT_NOT_READY') {
          aiLogger.info('[voiceTranscription] 本地模型未就绪，回退云端');
        } else {
          aiLogger.warn('[voiceTranscription] 本地转写失败，回退云端', error);
        }
      }
    }
  }

  aiLogger.info('[voiceTranscription] 使用云端 API 进行语音转写');
  try {
    const result = await transcribeCloudVoice({ audioPath, language, options });
    return {
      text: result.text,
      engine: 'cloud',
      ...(result.usage ? { usage: result.usage } : {}),
    };
  } catch (error) {
    throw normalizeCloudError(error);
  }
}

/** 云端异常归一化：能力禁用/调用失败转为可展示转写错误 */
function normalizeCloudError(error: unknown): unknown {
  if (error instanceof VoiceCapabilityError) {
    return new VoiceTranscriptionError('cloud-disabled', error.message);
  }
  if (error instanceof XaiVoiceError) {
    return new VoiceTranscriptionError(
      'cloud-failed',
      `xAI 语音转写失败：${error.message}`,
    );
  }
  return error;
}

/**
 * 转写一段音频
 *
 * @param input 音频路径或 base64 数据
 * @returns 文本与实际引擎
 */
export async function transcribeVoiceFile(
  input: VoiceFileTranscriptionInput,
): Promise<VoiceFileTranscriptionResult> {
  const explicitPath = (input.audioPath ?? '').trim();
  if (!explicitPath && !input.audioBase64) {
    throw new VoiceTranscriptionError(
      'missing-audio',
      '缺少音频文件或音频数据，请先选择音频文件或重新录制。',
    );
  }

  let audioPath = explicitPath;
  let tempAudioPath: string | undefined;
  if (audioPath) {
    if (input.validatePath !== false) {
      assertReadableAudioPath(audioPath);
    }
  } else {
    tempAudioPath = await writeBase64Audio(input.audioBase64 ?? '', input.audioFileName);
    audioPath = tempAudioPath;
  }

  const settings = resolveVoiceSttSettings();
  const language = resolveRequestLanguage(input.language, settings.sttLanguage);
  try {
    return await runTranscription(audioPath, language, input.options ?? {});
  } finally {
    if (tempAudioPath) {
      try {
        await fs.promises.unlink(tempAudioPath);
      } catch {
        // info 临时文件已被清理
      }
    }
  }
}
