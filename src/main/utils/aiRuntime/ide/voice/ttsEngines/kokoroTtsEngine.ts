/**
 * Kokoro 本地神经语音引擎
 *
 * 口径：
 * - 模型未安装时抛 LOCAL_TTS_NOT_READY，由调度层回退系统语音；
 * - 文本按句子分片串行合成，首片合成完成即开始播放，后续分片边播边合成；
 * - 合成与播放严格串行，后到请求排队；
 * - 有 PCM 订阅者时优先走连续 PCM，推送失败立即回退 WAV 分片；
 * - 合成结果按 voice/rate/volume/text 写入缓存，命中时跳过模型加载与推理；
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
import {
  endPcmStream,
  hasPcmStreamClient,
  pushPcmStreamChunk,
  startPcmStream,
  stopPcmStream,
} from '../pcmStreamHub';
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
  /** PCM 连续流能力（缺省使用进程级中枢） */
  pcmStream?: {
    /** 是否存在订阅者 */
    hasClient?: () => boolean;
    /** 开始流 */
    start?: (sampleRate: number) => boolean;
    /** 推送分片 */
    push?: (samples: Float32Array) => boolean;
    /** 结束流 */
    end?: () => void;
    /** 停止流 */
    stop?: () => void;
  };
  /** 合成缓存目录（缺省 userData/tts-cache） */
  cacheDir?: () => string;
  /** 缓存策略（缺省读取语音设置） */
  cachePolicy?: () => TtsCachePolicy;
}

/** 已入队未播完的分片上限（控制临时文件与播放进程数） */
const MAX_PENDING_CHUNKS = 2;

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
  const pcmStream = {
    hasClient: deps.pcmStream?.hasClient ?? hasPcmStreamClient,
    start: deps.pcmStream?.start ?? startPcmStream,
    push: deps.pcmStream?.push ?? pushPcmStreamChunk,
    end: deps.pcmStream?.end ?? endPcmStream,
    stop: deps.pcmStream?.stop ?? stopPcmStream,
  };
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

  /** 分片合成并逐片播放：首片就绪即播，后续分片边播边合成 */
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
    /** 合成样本（缓存开关开启时收集） */
    const collectedSamples: Float32Array[] = [];
    /** 缓存音频采样率 */
    let cacheSampleRate = DEFAULT_TTS_SAMPLE_RATE;
    /** 播放链：保证分片按合成顺序播放 */
    let playback: Promise<void> = Promise.resolve();
    /** 已入队未播完的分片（用于背压） */
    const pendingPlays: Promise<void>[] = [];
    /** 已产出的分片数 */
    let produced = 0;
    /** 是否使用连续 PCM 流（有订阅者时优先） */
    let usePcm = pcmStream.hasClient();
    /** 连续流是否已开始 */
    let streamStarted = false;

    /** 推送一个分片到连续 PCM 流（返回是否成功） */
    const pushChunk = (samples: Float32Array, sampleRate: number): boolean => {
      if (!streamStarted) {
        if (!pcmStream.start(sampleRate)) {
          return false;
        }
        streamStarted = true;
      }
      // info 音量在送入流前缩放，避让增益由渲染层单独处理
      const scale = Math.max(0, Math.min(100, profile.volume)) / 100;
      const scaled =
        scale === 1 ? samples : Float32Array.from(samples, (value) => value * scale);
      const pushed = pcmStream.push(scaled);
      if (pushed) {
        produced += 1;
      }
      return pushed;
    };

    /** 写入一个分片并排入播放链 */
    const enqueueChunk = async (
      samples: Float32Array,
      sampleRate: number,
    ): Promise<void> => {
      const filePath = path.join(tempDir(), `kokoro-tts-${randomUUID()}.wav`);
      try {
        await fs.promises.writeFile(
          filePath,
          encodeWav(samples, sampleRate, profile.volume),
        );
      } catch (error) {
        throw new TtsEngineError(
          'LOCAL_TTS_FAILED',
          `Kokoro 音频写入失败：${toErrorMessage(error)}`,
          error,
        );
      }
      produced += 1;
      playback = playback
        .then(async () => {
          // info 中断后已排队分片直接跳过，不再出声
          if (epoch !== stopEpoch) {
            return;
          }
          await play(filePath);
        })
        .finally(() => {
          void fs.promises.unlink(filePath).catch(() => undefined);
        });
      pendingPlays.push(playback.catch(() => undefined));
    };

    /** 将本轮合成结果写入缓存（失败不影响播放） */
    const persistCache = (): Promise<string | null> => {
      if (!policy.enabled || collectedSamples.length === 0) {
        return Promise.resolve(null);
      }
      const merged = concatAudioSamples(collectedSamples);
      if (merged.length === 0) {
        return Promise.resolve(null);
      }
      const cacheFilePath = path.join(
        tempDir(),
        `kokoro-cache-${randomUUID()}.wav`,
      );
      return fs.promises
        .writeFile(cacheFilePath, encodeWav(merged, cacheSampleRate, profile.volume))
        .then(() => storeTtsCache(cacheKey, cacheFilePath, cacheDir(), policy.limitBytes))
        .catch(() => null)
        .finally(() => fs.promises.unlink(cacheFilePath).catch(() => undefined));
    };

    try {
      for (const chunk of splitKokoroChunks(context.text)) {
        if (epoch !== stopEpoch) {
          throw createAbortError();
        }
        // info 播放积压达到上限时先等最早一片播完，避免分片无限堆积
        if (!usePcm && pendingPlays.length >= MAX_PENDING_CHUNKS) {
          const oldest = pendingPlays.shift();
          if (oldest) {
            await oldest;
          }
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
        if (policy.enabled) {
          collectedSamples.push(audio.samples);
          cacheSampleRate = audio.sampleRate;
        }
        // info 有订阅者时走连续 PCM；推送失败立即回退 WAV 分片
        if (usePcm && pushChunk(audio.samples, audio.sampleRate)) {
          continue;
        }
        usePcm = false;
        if (streamStarted) {
          pcmStream.end();
          streamStarted = false;
        }
        await enqueueChunk(audio.samples, audio.sampleRate);
      }
    } catch (error) {
      if (streamStarted) {
        pcmStream.stop();
      }
      throw error;
    }
    if (produced === 0) {
      throw new TtsEngineError('LOCAL_TTS_FAILED', 'Kokoro 未返回音频');
    }
    const cachePromise = persistCache();
    if (usePcm) {
      pcmStream.end();
      await cachePromise;
      return;
    }
    try {
      // info 播放与缓存导出并行，播放结束前不阻塞缓存落盘
      await playback;
    } catch (error) {
      if (epoch !== stopEpoch) {
        throw createAbortError();
      }
      throw new TtsEngineError(
        'LOCAL_TTS_FAILED',
        `Kokoro 播放失败：${toErrorMessage(error)}`,
        error,
      );
    } finally {
      await cachePromise;
    }
    if (epoch !== stopEpoch) {
      throw createAbortError();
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
      pcmStream.stop();
    },
  };
}

/** 进程级 Kokoro 引擎 */
export const kokoroTtsEngine = createKokoroTtsEngine();
