// info 语音讨论 STT 引擎适配层：本地 Whisper / OpenAI 兼容 / FunASR 三路转写
// info 在线任一协议失败回退本地（可用时）；本地模式失败不回退在线直接抛错
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DiscussionSttSettings } from '../../../../../../shared/ide/discussionVoiceSettings';
import type { LocalSttTier } from '../../../../../../shared/ide/localVoiceModels';
import {
  isLocalSttAvailable,
  transcribeWithLocalStt,
} from '../../../../aiRuntime/ide/voice/localSttRuntime';
import { resolveVoiceSttSettings } from '../../../../aiRuntime/ide/voice/voiceSettingsCore';
import { CACHE_PATH } from '../../../../../config/folderAssets';

/** STT 转写结果 */
export interface SttTranscribeResult {
  /** 识别文本 */
  text: string;
  /** 实际引擎 */
  engine: 'local' | 'online' | 'online-fallback-local';
}

/** 转写入参 */
export interface SttTranscribeParams {
  /** 音频 base64（WAV 容器） */
  audioBase64: string;
  /** STT 生效配置 */
  stt: DiscussionSttSettings;
  /** 已解码音频 Buffer（供本地引擎写临时文件与 funasr 原始 PCM 用） */
  audioBuffer: Buffer;
}

/** 在线请求超时（毫秒） */
const ONLINE_TIMEOUT_MS = 30_000;

/** WAV 头固定字节数（funasr 需要去头的原始 PCM16） */
const WAV_HEADER_BYTES = 44;

/** 本地模式转写：写临时 wav 文件 → transcribeWithLocalStt → finally 清理 */
async function transcribeLocal(
  audioBuffer: Buffer,
  stt: DiscussionSttSettings,
  tier: LocalSttTier,
): Promise<string> {
  // info 本地引擎不可用直接抛错（本地模式失败不回退在线）
  if (!isLocalSttAvailable(tier)) {
    throw new Error('local-stt-unavailable');
  }
  const tempPath = path.join(CACHE_PATH, `disc-stt-${randomUUID()}.wav`);
  try {
    await fs.promises.writeFile(tempPath, audioBuffer);
    return await transcribeWithLocalStt(tempPath, { tier, language: stt.language });
  } finally {
    try {
      await fs.promises.unlink(tempPath);
    } catch {
      // info 临时文件已被清理或从未写入
    }
  }
}

/** OpenAI 兼容协议转写：multipart/form-data（file/model/language）+ Bearer */
async function transcribeOpenai(audioBuffer: Buffer, stt: DiscussionSttSettings): Promise<string> {
  const form = new FormData();
  const bytes = new Uint8Array(audioBuffer);
  form.append('file', new Blob([bytes.buffer as ArrayBuffer], { type: 'audio.wav' }), 'audio.wav');
  form.append('model', stt.model);
  form.append('language', stt.language);
  const res = await fetch(`${stt.baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${stt.apiKey}` },
    body: form,
    signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`stt-http-${res.status}`);
  }
  const data = (await res.json()) as { text?: unknown };
  return typeof data.text === 'string' ? data.text : '';
}

/** FunASR 协议转写：原始 PCM16（去 WAV 头）octet-stream + X-Max-Audio-Sec */
async function transcribeFunasr(audioBuffer: Buffer, stt: DiscussionSttSettings): Promise<string> {
  const res = await fetch(`${stt.baseUrl}/api/stt`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Max-Audio-Sec': '30',
    },
    body: new Uint8Array(audioBuffer.subarray(WAV_HEADER_BYTES)),
    signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`stt-http-${res.status}`);
  }
  const data = (await res.json()) as { text?: unknown };
  return typeof data.text === 'string' ? data.text : '';
}

/** 在线转写：按协议分派 */
async function transcribeOnline(audioBuffer: Buffer, stt: DiscussionSttSettings): Promise<string> {
  return stt.protocol === 'funasr' ? transcribeFunasr(audioBuffer, stt) : transcribeOpenai(audioBuffer, stt);
}

/**
 * 转写一段 16k mono PCM WAV 音频（base64）
 *
 * 在线失败回退本地（可用则转写，engine online-fallback-local；不可用则抛原始在线错误）；
 * 本地模式失败不回退在线，直接抛错。
 */
export async function transcribeSegment(params: SttTranscribeParams): Promise<SttTranscribeResult> {
  const { audioBuffer, stt } = params;
  // info 本地档位统一取「本地模型」页选择的 voice.sttLocalModel
  const localTier = resolveVoiceSttSettings().sttLocalModel;
  if (stt.mode === 'local') {
    return { text: await transcribeLocal(audioBuffer, stt, localTier), engine: 'local' };
  }
  try {
    return { text: await transcribeOnline(audioBuffer, stt), engine: 'online' };
  } catch (err) {
    // info 在线失败：本地可用则兜底转写；不可用则抛原始在线错误
    if (!isLocalSttAvailable(localTier)) {
      throw err;
    }
    return {
      text: await transcribeLocal(audioBuffer, stt, localTier),
      engine: 'online-fallback-local',
    };
  }
}
