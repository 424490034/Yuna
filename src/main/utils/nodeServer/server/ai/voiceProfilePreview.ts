// info 音色档案试听动作（tts-voice-profiles）
// info edge 档案：按档案音色/语速/音量落临时 wav 播放后清理；gptsovits 档案：服务 /preview 直接试听
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { VoiceProfileEngine } from '../../../../../shared/ide/voiceTtsSettings';
import { synthesizeEdgeWavFile } from '../../../aiRuntime/ide/voice/ttsFileWriters';
import { playWavFile } from '../../../aiRuntime/ide/voice/ttsEngines/playAudio';
import {
  callGptSovitsServer,
  ensureGptSovitsServer,
  gptSovitsNotReadyError,
} from '../../../aiRuntime/inference/gptsovits/gptsovitsServer';

/** 档案试听请求 */
export interface VoiceProfilePreviewRequest {
  /** 试听文本（缺省用内置短句） */
  text?: string;
  /** 档案引擎 */
  engine: VoiceProfileEngine;
  /** edge 音色（engine=edge 必填） */
  edgeVoice?: string;
  /** GPT-SoVITS 音色 id（engine=gptsovits 必填） */
  gptsovitsVoiceId?: string;
  /** 语速（缺省引擎默认） */
  rate?: number | null;
  /** 音量 0-100（缺省 100） */
  volume?: number;
  /** gptsovits 合成文本语言（缺省 zh） */
  textLang?: string;
}

/** 档案试听结果（失败降级为结果对象，不抛错） */
export type VoiceProfilePreviewResult =
  | { ok: true }
  | { ok: false; reason: string };

/** 等待播放结束（轮询 playWavFile 的 Promise 即播放完成） */
const PREVIEW_TIMEOUT_MS = 30_000;

/**
 * 试听一条音色档案
 *
 * @param request 试听请求
 * @returns 试听结果
 */
export async function previewVoiceProfile(
  request: VoiceProfilePreviewRequest,
): Promise<VoiceProfilePreviewResult> {
  const text = (request.text ?? '').trim() || '你好，这是当前音色的试听。';
  try {
    if (request.engine === 'edge') {
      if (!request.edgeVoice) {
        return { ok: false, reason: '缺少 edge 音色' };
      }
      const dir = await mkdtemp(join(tmpdir(), 'voice-preview-'));
      const outPath = join(dir, `preview-${randomUUID()}.wav`);
      try {
        await synthesizeEdgeWavFile(
          text,
          {
            engine: 'edge',
            edgeVoice: request.edgeVoice,
            localTtsModel: 'mms-en',
            localTtsVoice: '',
            systemVoice: '',
            rate: request.rate ?? null,
            volume: request.volume ?? 100,
          },
          outPath,
        );
        await playWavFile(outPath);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
      return { ok: true };
    }
    // info gptsovits 档案：服务端 /preview 试听（内部自行播放）
    if (!request.gptsovitsVoiceId) {
      return { ok: false, reason: '缺少 GPT-SoVITS 音色' };
    }
    if (!(await ensureGptSovitsServer())) {
      return { ok: false, reason: gptSovitsNotReadyError().message };
    }
    await callGptSovitsServer(
      '/preview',
      { body: { voice: request.gptsovitsVoiceId, text }, timeoutMs: PREVIEW_TIMEOUT_MS },
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
