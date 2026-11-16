/**
 * Kokoro 本地神经语音引擎
 *
 * 口径：
 * - 模型未安装时抛 LOCAL_TTS_NOT_READY，由调度层回退系统语音；
 * - 文本按句子分片串行合成，片间可响应中断，避免长文本一次性占用推理；
 * - 合成与播放严格串行，后到请求排队；
 * - 音色与语速由入口 profile 解析后注入，引擎不读取设置。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  rateToKokoroSpeed,
  resolveKokoroVoice,
} from '../../../../../../shared/ide/kokoroVoice';
import type { LocalTtsModelId } from '../../../../../../shared/ide/localVoiceModels';
import { TTS_MODELS_DIR } from '../../../inference/localModelPaths';
import { loadTtsPipeline } from '../../../inference/localVoicePipeline';
import { isLocalTtsModelReady } from '../localTtsReadiness';
import { resolveTtsCachePolicy, type TtsCachePolicy } from '../ttsCachePolicy';
import { splitKokoroChunks } from './kokoroChunks';
import { playWavFile, stopWavPlayback } from './playAudio';
import {
  buildTtsCacheKey,
  findTtsCache,
  resolveTtsCacheDir,
  storeTtsCache,
} from './ttsCache';
import {
  DEFAULT_TTS_SAMPLE_RATE,
  concatAudioSamples,
  encodeWav,
  extractRawAudio,
} from './ttsWav';
import {
  TtsEngineError,
  createAbortError,
  toErrorMessage,
  type TtsEngine,
  type TtsSpeakContext,
} from './types';

/** 可调用合成 pipeline */
export type KokoroPipelineCallable = (
  text: string,
  options?: Record<string, unknown>,
) => Promise<unknown>;

/** Kokoro 引擎可注入依赖（测试可覆盖） */
export interface KokoroTtsEngineDeps {
  /** 就绪判定 */
  isReady?: (model: LocalTtsModelId) => boolean | Promise<boolean>;
  /** 加载合成 pipeline */
  loadPipeline?: (model: LocalTtsModelId) => Promise<KokoroPipelineCallable>;
  /** 播放 WAV */
  play?: (filePath: string) => Promise<void>;
  /** 终止播放 */
  stopPlayback?: () => void;
  /** 临时目录 */
  tempDir?: () => string;
  /** 合成缓存目录（缺省 userData/tts-cache） */
  cacheDir?: () => string;
  /** 缓存策略（缺省读取语音设置） */
  cachePolicy?: () => TtsCachePolicy;
}

/** 默认 pipeline 加载 */
async function loadKokoroPipeline(model: LocalTtsModelId): Promise<KokoroPipelineCallable> {
  const pipeline = await loadTtsPipeline({
    id: model,
    cacheDir: TTS_MODELS_DIR,
    progress: () => undefined,
    signal: new AbortController().signal,
  });
  return pipeline as KokoroPipelineCallable;
}

/**
 * 创建 Kokoro 语音引擎
 * @param deps 可注入依赖
 * @returns 引擎实例
 */
export function createKokoroTtsEngine(deps: KokoroTtsEngineDeps = {}): TtsEngine {
  const isReady = deps.isReady ?? isLocalTtsModelReady;
  const loadPipeline = deps.loadPipeline ?? loadKokoroPipeline;
  const play = deps.play ?? playWavFile;
  const stopPlayback = deps.stopPlayback ?? stopWavPlayback;
  const tempDir = deps.tempDir ?? (() => os.tmpdir());
  const cacheDir = deps.cacheDir ?? resolveTtsCacheDir;
  const cachePolicy = deps.cachePolicy ?? resolveTtsCachePolicy;
  /** 停止序号：仅 stop 递增，用于丢弃在途与已排队的任务 */
  let stopEpoch = 0;
  /** 串行链：保证同一时刻只有一次合成与播放 */
  let serial: Promise<void> = Promise.resolve();

  /** 串行执行任务 */
  const runSerial = (task: () => Promise<void>): Promise<void> => {
    const run = serial.then(task, task);
    serial = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  /** 合成全部文本分片并播放 */
  const synthesizeAndPlay = async (
    context: TtsSpeakContext,
    epoch: number,
  ): Promise<void> => {
    const { profile } = context;
    if (!(await isReady(profile.localTtsModel))) {
      throw new TtsEngineError(
        'LOCAL_TTS_NOT_READY',
        'Kokoro 未安装：请先在「本地模型」页下载 Kokoro-82M',
      );
    }
    if (epoch !== stopEpoch) {
      throw createAbortError();
    }
    const voice = resolveKokoroVoice(profile.localTtsVoice);
    const speed = rateToKokoroSpeed(profile.rate);
    // info 缓存命中直接播放，跳过模型加载与推理
    const policy = cachePolicy();
    const cacheKey = policy.enabled
      ? buildTtsCacheKey({
          engine: 'local',
          model: 'kokoro',
          voice,
          rate: profile.rate,
          volume: profile.volume,
          text: context.text,
        })
      : '';
    const cached = policy.enabled
      ? await findTtsCache(cacheKey, cacheDir())
      : null;
    if (cached) {
      if (epoch !== stopEpoch) {
        throw createAbortError();
      }
      await play(cached);
      return;
    }
    let pipeline: KokoroPipelineCallable;
    try {
      pipeline = await loadPipeline(profile.localTtsModel);
    } catch (error) {
      if (error instanceof TtsEngineError) {
        throw error;
      }
      throw new TtsEngineError(
        'LOCAL_TTS_FAILED',
        `Kokoro 模型加载失败：${toErrorMessage(error)}`,
        error,
      );
    }
    const samples: Float32Array[] = [];
    let sampleRate = DEFAULT_TTS_SAMPLE_RATE;
    for (const chunk of splitKokoroChunks(context.text)) {
      if (epoch !== stopEpoch) {
        throw createAbortError();
      }
      let result: unknown;
      try {
        result = await pipeline(chunk, { voice, speed });
      } catch (error) {
        if (epoch !== stopEpoch) {
          throw createAbortError();
        }
        if (error instanceof TtsEngineError) {
          throw error;
        }
        throw new TtsEngineError(
          'LOCAL_TTS_FAILED',
          `Kokoro 合成失败：${toErrorMessage(error)}`,
          error,
        );
      }
      if (epoch !== stopEpoch) {
        throw createAbortError();
      }
      const audio = extractRawAudio(result);
      sampleRate = audio.sampleRate;
      samples.push(audio.samples);
    }
    if (epoch !== stopEpoch) {
      throw createAbortError();
    }
    const merged = concatAudioSamples(samples);
    if (merged.length === 0) {
      throw new TtsEngineError('LOCAL_TTS_FAILED', 'Kokoro 未返回音频');
    }
    const filePath = path.join(tempDir(), `kokoro-tts-${randomUUID()}.wav`);
    try {
      await fs.promises.writeFile(
        filePath,
        encodeWav(merged, sampleRate, profile.volume),
      );
      if (epoch !== stopEpoch) {
        throw createAbortError();
      }
      // info 直接播放刚生成的音频，同时并行导出缓存
      const exportPromise =
        policy.enabled
          ? storeTtsCache(
              cacheKey,
              filePath,
              cacheDir(),
              policy.limitBytes,
            ).catch(() => null)
          : null;
      try {
        await play(filePath);
      } finally {
        await exportPromise;
      }
    } catch (error) {
      if (error instanceof TtsEngineError) {
        throw error;
      }
      throw new TtsEngineError(
        'LOCAL_TTS_FAILED',
        `Kokoro 播放失败：${toErrorMessage(error)}`,
        error,
      );
    } finally {
      try {
        await fs.promises.unlink(filePath);
      } catch {
        // info 文件未创建或已清理
      }
    }
  };

  return {
    /** 合成并播放一段文本（分片串行） */
    async speak(context: TtsSpeakContext): Promise<void> {
      const text = context.text.trim();
      if (!text) {
        return;
      }
      const epoch = stopEpoch;
      await runSerial(() => synthesizeAndPlay({ ...context, text }, epoch));
    },
    /** 中断当前播放并丢弃在途结果 */
    stop(): void {
      stopEpoch += 1;
      stopPlayback();
    },
  };
}

/** 进程级 Kokoro 引擎 */
export const kokoroTtsEngine = createKokoroTtsEngine();
