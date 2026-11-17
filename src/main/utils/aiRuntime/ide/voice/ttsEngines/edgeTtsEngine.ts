/**
 * Edge 在线神经语音引擎（无需 Key）
 *
 * 合成协议见 edgeProtocol；本文件负责转码、播放、临时文件清理与中断。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import ffmpeg from 'fluent-ffmpeg';
import { playWavFile, stopWavPlayback } from './playAudio';
import {
  buildTtsCacheKey,
  findTtsCache,
  resolveTtsCacheDir,
  storeTtsCache,
} from './ttsCache';
import { resolveTtsCachePolicy, type TtsCachePolicy } from '../ttsCachePolicy';
import { EDGE_TTS_TIMEOUT_MS, synthesizeEdgeAudio } from './edgeProtocol';
import {
  TtsEngineError,
  createAbortError,
  toErrorMessage,
  type TtsEngine,
  type TtsSpeakContext,
} from './types';

export {
  EDGE_TTS_TIMEOUT_MS,
  buildEdgeConfigMessage,
  buildEdgeSsml,
  buildEdgeSsmlMessage,
  escapeXml,
  generateSecMsGec,
  parseEdgeAudioFrame,
  resolveEdgeLanguage,
  synthesizeEdgeAudio,
  toEdgeProsodyRate,
  type EdgeSynthesisHooks,
  type EdgeSynthesisSession,
} from './edgeProtocol';

/** 默认音色 */
const FALLBACK_VOICE = 'zh-CN-XiaoxiaoNeural';

/** Edge 引擎可注入依赖（测试可覆盖） */
export interface EdgeTtsEngineDeps {
  /** 合成器（rate 为 -10~10 语速，缺省不加 prosody） */
  synthesize?: (text: string, voice: string, rate?: number | null) => Promise<Buffer>;
  /** 音频转码（可带音量 0-100） */
  convert?: (inputPath: string, outputPath: string, volume?: number) => Promise<void>;
  /** 播放 */
  play?: (filePath: string) => Promise<void>;
  /** 终止播放 */
  stopPlayback?: () => void;
  /** 临时目录 */
  tempDir?: () => string;
  /** 合成缓存目录（缺省 userData/tts-cache） */
  cacheDir?: () => string;
  /** 缓存策略（缺省读取语音设置） */
  cachePolicy?: () => TtsCachePolicy;
  /** 超时毫秒 */
  timeoutMs?: number;
}

/** ffmpeg 转 16kHz 单声道 wav（音量小于 100 时应用 volume 滤镜） */
function convertToWav(
  inputPath: string,
  outputPath: string,
  volume?: number,
): Promise<void> {
  const command = ffmpeg(inputPath)
    .audioFrequency(16000)
    .audioChannels(1)
    .audioCodec('pcm_s16le')
    .format('wav');
  if (volume !== undefined && volume < 100) {
    command.audioFilters(`volume=${Math.max(0, volume) / 100}`);
  }
  return new Promise((resolve, reject) => {
    command
      .on('end', () => resolve())
      .on('error', (error) => reject(error))
      .save(outputPath);
  });
}

/** 删除临时文件 */
async function cleanupFiles(files: string[]): Promise<void> {
  await Promise.all(
    files.map(async (file) => {
      try {
        await fs.promises.unlink(file);
      } catch {
        // info 文件未创建或已清理
      }
    }),
  );
}

/**
 * 创建 Edge 语音引擎
 * @param deps 可注入依赖
 * @returns 引擎实例
 */
export function createEdgeTtsEngine(deps: EdgeTtsEngineDeps = {}): TtsEngine {
  const timeoutMs = deps.timeoutMs ?? EDGE_TTS_TIMEOUT_MS;
  const tempDir = deps.tempDir ?? (() => os.tmpdir());
  const cacheDir = deps.cacheDir ?? resolveTtsCacheDir;
  const cachePolicy = deps.cachePolicy ?? resolveTtsCachePolicy;
  const play = deps.play ?? playWavFile;
  const stopPlayback = deps.stopPlayback ?? stopWavPlayback;
  const convert = deps.convert ?? convertToWav;
  let activeAbort: ((error: Error) => void) | null = null;
  let aborted = false;

  const synthesize =
    deps.synthesize ??
    ((text: string, voice: string, rate?: number | null) =>
      synthesizeEdgeAudio(
        text,
        voice,
        {
          timeoutMs,
          onSession: (session) => {
            activeAbort = session.abort;
          },
          onSettled: () => {
            activeAbort = null;
          },
        },
        rate,
      ));

  return {
    /** 合成并播放一段文本 */
    async speak(context: TtsSpeakContext): Promise<void> {
      const text = context.text.trim();
      if (!text) {
        return;
      }
      aborted = false;
      const voice = context.profile.edgeVoice || FALLBACK_VOICE;
      const policy = cachePolicy();
      // info 文本 + 音色 + 语速 + 音量一致时直接播放缓存，跳过在线合成
      const cacheKey = policy.enabled
        ? buildTtsCacheKey({
            engine: 'edge',
            voice,
            rate: context.profile.rate,
            volume: context.profile.volume,
            text,
          })
        : '';
      const cached = policy.enabled
        ? await findTtsCache(cacheKey, cacheDir())
        : null;
      if (cached) {
        if (aborted) {
          throw createAbortError();
        }
        await play(cached);
        return;
      }
      const base = path.join(tempDir(), `edge-tts-${randomUUID()}`);
      const mp3Path = `${base}.mp3`;
      const wavPath = `${base}.wav`;
      try {
        let audio: Buffer;
        try {
          audio = await synthesize(text, voice, context.profile.rate);
        } catch (error) {
          if (aborted) {
            throw createAbortError();
          }
          if (error instanceof TtsEngineError) {
            throw error;
          }
          throw new TtsEngineError(
            'EDGE_TTS_FAILED',
            `Edge 语音合成失败：${toErrorMessage(error)}`,
            error,
          );
        }
        if (aborted) {
          throw createAbortError();
        }
        await fs.promises.writeFile(mp3Path, audio);
        try {
          await convert(mp3Path, wavPath, context.profile.volume);
        } catch (error) {
          throw new TtsEngineError(
            'EDGE_TTS_FAILED',
            `Edge 音频转码失败：${toErrorMessage(error)}`,
            error,
          );
        }
        if (aborted) {
          throw createAbortError();
        }
        // info 直接播放刚生成的音频，同时并行导出缓存；导出失败不阻断播放
        const exportPromise = policy.enabled
          ? storeTtsCache(cacheKey, wavPath, cacheDir(), policy.limitBytes).catch(
              () => null,
            )
          : null;
        try {
          await play(wavPath);
        } finally {
          await exportPromise;
        }
      } finally {
        activeAbort = null;
        await cleanupFiles([mp3Path, wavPath]);
      }
    },
    /** 中断连接与播放 */
    stop(): void {
      aborted = true;
      activeAbort?.(createAbortError());
      activeAbort = null;
      stopPlayback();
    },
  };
}

/** 进程级 Edge 引擎 */
export const edgeTtsEngine = createEdgeTtsEngine();
