/**
 * 本地模型语音合成引擎
 *
 * 口径：
 * - 未下载（无就绪标记或无权重）直接抛 LOCAL_TTS_NOT_READY，由调度层回退系统语音；
 * - 就绪后复用本地模型 pipeline 生成 Float32 音频；
 * - 自行编码 16-bit PCM WAV，播放复用 Edge 引擎的 WAV 播放器。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import ffmpeg from 'fluent-ffmpeg';
import {
  LOCAL_TTS_MODELS,
  type LocalTtsModelId,
} from '../../../../../../shared/ide/localVoiceModels';
import { TTS_MODELS_DIR } from '../../../inference/localModelPaths';
import { loadTtsPipeline, peekTtsPipeline } from '../../../inference/localVoicePipeline';
import {
  callGptSovitsServer,
  ensureGptSovitsServer,
  stopGptSovitsPlayback,
  waitGptSovitsPlayback,
} from '../../../inference/gptsovits/gptsovitsServer';
import { getDefaultGptSovitsVoice } from '../../../inference/gptsovits/gptsovitsVoices';
import { getGptSovitsSettings } from '../../../inference/gptsovits/gptsovitsSettings';
import { isGptSovitsTtsReady } from '../../../inference/gptsovits/gptsovitsService';
import { playWavFile, stopWavPlayback } from './playAudio';
import {
  TtsEngineError,
  createAbortError,
  toErrorMessage,
  type TtsEngine,
  type TtsSpeakContext,
} from './types';

/** 就绪标记文件名 */
const READY_MARKER = '.ready.json';

/** 默认采样率（模型未返回时兜底） */
const DEFAULT_SAMPLE_RATE = 24_000;

/** 语速映射为 atempo 倍数（-10~10 → 0.5~2.0 对称；0 或缺省不变速） */
export function rateToTempo(rate: number | null | undefined): number | null {
  if (rate === null || rate === undefined || !Number.isFinite(rate) || rate === 0) {
    return null;
  }
  const clamped = Math.min(10, Math.max(-10, rate));
  const tempo =
    clamped > 0 ? 1 + clamped / 10 : 1 / (1 - clamped / 10);
  return Math.min(2, Math.max(0.5, tempo));
}

/**
 * 按语速对 wav 做变速（atempo 保持音高）
 * @param inputPath 原始 wav
 * @param outputPath 变速后 wav
 * @param rate 语速（-10~10）
 * @returns 无变速时不写文件
 */
export function applyWavRate(
  inputPath: string,
  outputPath: string,
  rate: number | null | undefined,
): Promise<void> {
  const tempo = rateToTempo(rate);
  if (tempo === null) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .audioFilters(`atempo=${tempo.toFixed(3)}`)
      .on('end', () => resolve())
      .on('error', (error) => reject(error))
      .save(outputPath);
  });
}

/** 本地 TTS pipeline 可调用形状 */
export type LocalTtsPipelineCallable = (
  text: string,
  options?: Record<string, unknown>,
) => Promise<unknown>;

/** 本地引擎可注入依赖（测试可覆盖） */
export interface LocalTtsEngineDeps {
  /** 就绪判定 */
  isReady?: (model: LocalTtsModelId) => boolean | Promise<boolean>;
  /** 加载 pipeline */
  loadPipeline?: (model: LocalTtsModelId) => Promise<LocalTtsPipelineCallable>;
  /** 播放 */
  play?: (filePath: string) => Promise<void>;
  /** 终止播放 */
  stopPlayback?: () => void;
  /** 临时目录 */
  tempDir?: () => string;
}

/** 判断未知值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 读取模型就绪标记 */
async function readReadyMarker(): Promise<string | null> {
  try {
    const raw = await fs.promises.readFile(path.join(TTS_MODELS_DIR, READY_MARKER), 'utf8');
    const parsed = JSON.parse(raw) as { modelId?: unknown };
    return typeof parsed.modelId === 'string' ? parsed.modelId : null;
  } catch {
    return null;
  }
}

/** 仓库权重目录是否存在文件 */
async function hasRepoWeights(repo: string): Promise<boolean> {
  const candidates = [
    path.join(TTS_MODELS_DIR, ...repo.split('/')),
    path.join(TTS_MODELS_DIR, `models--${repo.replace('/', '--')}`),
  ];
  for (const dir of candidates) {
    try {
      const entries = await fs.promises.readdir(dir);
      if (entries.length > 0) {
        return true;
      }
    } catch {
      // info 目录不存在
    }
  }
  return false;
}

/**
 * 判断本地合成模型是否就绪
 * @param model 模型标识
 * @returns 是否可推理
 */
export async function isLocalTtsModelReady(model: LocalTtsModelId): Promise<boolean> {
  // info GPT-SoVITS 需引擎与默认音色同时就绪
  if (model === 'gptsovits') {
    return isGptSovitsTtsReady();
  }
  if (peekTtsPipeline(model)) {
    return true;
  }
  const markerModelId = await readReadyMarker();
  if (markerModelId !== model) {
    return false;
  }
  const spec = LOCAL_TTS_MODELS[model];
  return hasRepoWeights(spec.repo);
}

/** 从 pipeline 结果提取音频样本与采样率 */
export function extractRawAudio(result: unknown): {
  samples: Float32Array;
  sampleRate: number;
} {
  if (Array.isArray(result)) {
    if (result.length === 0) {
      throw new TtsEngineError('LOCAL_TTS_FAILED', '本地模型未返回音频');
    }
    return extractRawAudio(result[0]);
  }
  if (!isRecord(result)) {
    throw new TtsEngineError('LOCAL_TTS_FAILED', '本地模型返回格式无法识别');
  }
  const sampleRate =
    typeof result.sampling_rate === 'number' && result.sampling_rate > 0
      ? result.sampling_rate
      : DEFAULT_SAMPLE_RATE;
  const audio = result.audio;
  if (audio instanceof Float32Array) {
    return { samples: audio, sampleRate };
  }
  if (isRecord(audio) && audio.data instanceof Float32Array) {
    return { samples: audio.data, sampleRate };
  }
  throw new TtsEngineError('LOCAL_TTS_FAILED', '本地模型未返回音频样本');
}

/** 写入 WAV 的 44 字节 RIFF 头 */
function writeWavHeader(buffer: Buffer, dataLength: number, sampleRate: number): void {
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataLength, 40);
}

/**
 * 将 Float32 样本编码为 16-bit PCM WAV
 * @param samples 归一化音频样本
 * @param sampleRate 采样率
 * @param volume 音量（0-100；缺省 100）
 * @returns WAV 字节
 */
export function encodeWav(
  samples: Float32Array,
  sampleRate: number,
  volume = 100,
): Buffer {
  const dataLength = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataLength);
  writeWavHeader(buffer, dataLength, sampleRate);
  /** 音量缩放系数 */
  const scale = Math.max(0, Math.min(100, volume)) / 100;
  for (let index = 0; index < samples.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[index] * scale));
    const value = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    buffer.writeInt16LE(Math.round(value), 44 + index * 2);
  }
  return buffer;
}

/** 默认 pipeline 加载 */
async function loadLocalPipeline(model: LocalTtsModelId): Promise<LocalTtsPipelineCallable> {
  const pipe = await loadTtsPipeline({
    id: model,
    cacheDir: TTS_MODELS_DIR,
    progress: () => undefined,
    signal: new AbortController().signal,
  });
  return pipe as unknown as LocalTtsPipelineCallable;
}

/**
 * 调用 GPT-SoVITS 本地服务合成并播放
 * @param text 待合成文本
 * @param volume 播放音量（0-100；缺省服务默认）
 * @param awaitCompletion 是否等待播放结束
 * @param rate 语速（-10~10；按倍数叠加到服务默认语速）
 */
async function speakGptSovits(
  text: string,
  volume: number | undefined,
  awaitCompletion: boolean,
  rate?: number | null,
): Promise<void> {
  const voice = await getDefaultGptSovitsVoice();
  if (!voice) {
    throw new TtsEngineError('LOCAL_TTS_NOT_READY', 'GPT-SoVITS 尚未配置可用音色');
  }
  if (!(await ensureGptSovitsServer())) {
    throw new TtsEngineError('LOCAL_TTS_NOT_READY', 'GPT-SoVITS 服务未就绪');
  }
  const settings = getGptSovitsSettings();
  // info 语速叠加：服务默认语速 × 对称变速倍数，夹取到 0.5~2 倍
  const tempo = rateToTempo(rate);
  const speed = tempo === null ? settings.speed : Math.min(2, Math.max(0.5, settings.speed * tempo));
  const result = await callGptSovitsServer<{ ok?: boolean; seq?: number }>('/speak', {
    body: {
      text,
      voice: '',
      speed,
      text_lang: voice.textLang || 'zh',
      ...(volume !== undefined ? { volume } : {}),
      wait: awaitCompletion,
    },
    timeoutMs: awaitCompletion ? 90_000 : 20_000,
  });
  // info 等待模式要求拿到真实播放终态，服务端已同步等待；这里再兜底轮询一次
  if (awaitCompletion && typeof result?.seq === 'number') {
    await waitGptSovitsPlayback(result.seq);
  }
}

/**
 * 创建本地模型语音引擎
 * @param deps 可注入依赖
 * @returns 引擎实例
 */
export function createLocalTtsEngine(deps: LocalTtsEngineDeps = {}): TtsEngine {
  const isReady = deps.isReady ?? isLocalTtsModelReady;
  const loadPipeline = deps.loadPipeline ?? loadLocalPipeline;
  const play = deps.play ?? playWavFile;
  const stopPlayback = deps.stopPlayback ?? stopWavPlayback;
  const tempDir = deps.tempDir ?? (() => os.tmpdir());
  // info 生成序号：stop 后旧的推理结果不再播放
  let generation = 0;

  return {
    /** 生成并播放一段文本 */
    async speak(context: TtsSpeakContext): Promise<void> {
      const text = context.text.trim();
      if (!text) {
        return;
      }
      const { profile } = context;
      const model = profile.localTtsModel;
      const current = generation + 1;
      generation = current;
      if (model === 'gptsovits') {
        if (!(await isReady(model))) {
          throw new TtsEngineError('LOCAL_TTS_NOT_READY', 'GPT-SoVITS 尚未配置可用音色');
        }
        await speakGptSovits(
          text,
          profile.volume,
          context.options?.awaitCompletion === true,
          profile.rate,
        );
        return;
      }
      if (!(await isReady(model))) {
        throw new TtsEngineError(
          'LOCAL_TTS_NOT_READY',
          `本地语音模型 ${model} 未下载`,
        );
      }
      const baseName = `local-tts-${randomUUID()}`;
      const rawPath = path.join(tempDir(), `${baseName}-raw.wav`);
      const filePath = path.join(tempDir(), `${baseName}.wav`);
      try {
        let result: unknown;
        try {
          const pipeline = await loadPipeline(model);
          const options: Record<string, unknown> = {};
          // info 仅声明支持 voice 的模型传入音色；留空时使用模型默认
          if (LOCAL_TTS_MODELS[model].supportsVoice && profile.localTtsVoice) {
            options.voice = profile.localTtsVoice;
          }
          result = await pipeline(text, options);
        } catch (error) {
          if (error instanceof TtsEngineError) {
            throw error;
          }
          throw new TtsEngineError(
            'LOCAL_TTS_FAILED',
            `本地语音推理失败：${toErrorMessage(error)}`,
            error,
          );
        }
        if (current !== generation) {
          throw createAbortError();
        }
        const { samples, sampleRate } = extractRawAudio(result);
        await fs.promises.writeFile(rawPath, encodeWav(samples, sampleRate, profile.volume));
        // info 语速非 0 时用 ffmpeg atempo 变速（保持音高），未设置直接播放原始 wav
        const tempo = rateToTempo(profile.rate);
        const playbackPath = tempo === null ? rawPath : filePath;
        if (tempo !== null) {
          await applyWavRate(rawPath, filePath, profile.rate);
        }
        await play(playbackPath);
      } finally {
        for (const file of [rawPath, filePath]) {
          try {
            await fs.promises.unlink(file);
          } catch {
            // info 文件未创建或已清理
          }
        }
      }
    },
    /** 终止播放（推理本身不可中断，靠序号丢弃结果） */
    stop(): void {
      generation += 1;
      stopPlayback();
      void stopGptSovitsPlayback();
    },
  };
}

/** 进程级本地模型引擎 */
export const localTtsEngine = createLocalTtsEngine();
