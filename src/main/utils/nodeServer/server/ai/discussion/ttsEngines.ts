// info 语音讨论 TTS 引擎适配层：按生效配置路由合成引擎，产出可广播的音频 Buffer
// info online 走 OpenAI 兼容 /audio/speech；system/local 沿用「语音合成」页引擎配置落临时 wav 后读回 Buffer
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DiscussionSpeaker } from '../../../../../../shared/ide/discussionSettings';
import type { DiscussionTtsSettings } from '../../../../../../shared/ide/discussionVoiceSettings';
import type { TtsVoiceParams } from '../../../../../../shared/ide/voiceTtsSettings';
import { resolveSpeakerVoice } from './moderatorVoices';
import { synthesizeLocalWavFile, synthesizeSystemWavFile } from '../../../../aiRuntime/ide/voice/ttsFileWriters';
import { resolveTtsProfileForEntry } from '../../../../aiRuntime/ide/voice/voiceSettingsCore';

/** TTS 合成结果 */
export interface TtsSynthesisResult {
  /** 音频字节（mp3/wav 原始 bytes） */
  audio: Buffer;
  /** MIME 类型（audio/mp3 | audio/wav） */
  mime: string;
}

/** 在线合成请求超时（毫秒） */
const ONLINE_TIMEOUT_MS = 20_000;

/** system/local 模式合成：沿用「语音合成」页 profile 落临时 wav → 读回 Buffer，完成后清理临时目录 */
async function synthesizeViaWavFile(
  text: string,
  write: (value: string, profile: TtsVoiceParams, outPath: string) => Promise<void>,
): Promise<TtsSynthesisResult> {
  const profile = resolveTtsProfileForEntry();
  const dir = await mkdtemp(join(tmpdir(), 'discussion-tts-'));
  const outPath = join(dir, `sentence-${randomUUID()}.wav`);
  try {
    await write(text, profile, outPath);
    const audio = await readFile(outPath);
    return { audio, mime: 'audio/wav' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** 合成单句音频（按生效配置路由引擎；speaker 提供时按角色解析音色） */
export async function synthesizeSentence(
  text: string,
  tts: DiscussionTtsSettings,
  speaker?: DiscussionSpeaker,
): Promise<TtsSynthesisResult> {
  // info 在线模式：POST OpenAI 兼容 /audio/speech 端点
  if (tts.mode === 'online') {
    return synthesizeOnline(text, tts, speaker);
  }
  // info system 模式：系统语音落 wav（沿用「语音合成」页系统音色/语速/音量）
  if (tts.mode === 'system') {
    return synthesizeViaWavFile(text, synthesizeSystemWavFile);
  }
  // info local 模式：本地模型落 wav（沿用「语音合成」页本地模型/音色）
  return synthesizeViaWavFile(text, synthesizeLocalWavFile);
}

/** 在线模式合成：请求形态与错误语义按 OpenAI 兼容约定 */
async function synthesizeOnline(
  text: string,
  tts: DiscussionTtsSettings,
  speaker?: DiscussionSpeaker,
): Promise<TtsSynthesisResult> {
  // info baseUrl 必填：空串直接抛错（配置未填在线服务地址）
  if (!tts.baseUrl) {
    throw new Error('tts-base-url-missing');
  }
  // info 角色音色解析：speaker 缺省或映射缺失时回退用户默认音色
  const voice = resolveSpeakerVoice(speaker, tts) || tts.voice;
  const res = await fetch(`${tts.baseUrl}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tts.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: tts.model,
      voice,
      speed: tts.speed,
      input: text,
      response_format: 'mp3',
    }),
    signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS),
  });
  // info 非 200 视为合成失败（含 status 便于上层诊断）
  if (!res.ok) {
    throw new Error(`tts-http-${res.status}`);
  }
  // info 200：响应体为音频原始字节（mp3）
  const audio = Buffer.from(await res.arrayBuffer());
  return { audio, mime: 'audio/mp3' };
}
