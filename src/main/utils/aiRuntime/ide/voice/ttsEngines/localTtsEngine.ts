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
import {
  LOCAL_TTS_MODELS,
  type LocalTtsModelId,
} from '../../../../../../shared/ide/localVoiceModels';
import { TTS_MODELS_DIR } from '../../../inference/localModelPaths';
import { loadTtsPipeline } from '../../../inference/localVoicePipeline';
import {
  callGptSovitsServer,
  ensureGptSovitsServer,
  stopGptSovitsPlayback,
  synthesizeGptSovitsWav,
  waitGptSovitsPlayback,
} from '../../../inference/gptsovits/gptsovitsServer';
import { getDefaultGptSovitsVoice } from '../../../inference/gptsovits/gptsovitsVoices';
import { getGptSovitsSettings } from '../../../inference/gptsovits/gptsovitsSettings';
import { isLocalTtsModelReady } from '../localTtsReadiness';
import { resolveTtsCachePolicy, type TtsCachePolicy } from '../ttsCachePolicy';
import { playWavFile, stopWavPlayback } from './playAudio';
import { kokoroTtsEngine } from './kokoroTtsEngine';
import {
  applyWavRate,
  applyWavVolume,
  rateToTempo,
} from './ttsRate';
import {
  buildTtsCacheKey,
  findTtsCache,
  resolveTtsCacheDir,
  storeTtsCache,
} from './ttsCache';
import { encodeWav, extractRawAudio } from './ttsWav';
import {
  TtsEngineError,
  createAbortError,
  toErrorMessage,
  type TtsEngine,
  type TtsSpeakContext,
} from './types';

export { encodeWav, extractRawAudio } from './ttsWav';
export { applyWavRate, rateToTempo } from './ttsRate';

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
  /** 合成缓存目录（缺省 userData/tts-cache） */
  cacheDir?: () => string;
  /** 缓存策略（缺省读取语音设置） */
  cachePolicy?: () => TtsCachePolicy;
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
  const cacheDir = deps.cacheDir ?? resolveTtsCacheDir;
  const cachePolicy = deps.cachePolicy ?? resolveTtsCachePolicy;
  // info 生成序号：stop 后旧的推理结果不再播放
  let generation = 0;

  /** GPT-SoVITS 缓存路径：/synthesize 取 WAV → 音量处理 → 缓存 → 本地播放 */
  const speakGptSovitsCached = async (
    context: TtsSpeakContext,
    current: number,
    policy: TtsCachePolicy,
  ): Promise<void> => {
    const { profile } = context;
    const text = context.text.trim();
    const voice = await getDefaultGptSovitsVoice();
    if (!voice) {
      throw new TtsEngineError('LOCAL_TTS_NOT_READY', 'GPT-SoVITS 尚未配置可用音色');
    }
    if (!(await ensureGptSovitsServer())) {
      throw new TtsEngineError('LOCAL_TTS_NOT_READY', 'GPT-SoVITS 服务未就绪');
    }
    const settings = getGptSovitsSettings();
    const tempo = rateToTempo(profile.rate);
    const speed =
      tempo === null
        ? settings.speed
        : Math.min(2, Math.max(0.5, settings.speed * tempo));
    const key = buildTtsCacheKey({
      engine: 'gptsovits',
      model: 'gptsovits',
      voice: voice.id,
      rate: speed,
      volume: profile.volume,
      extra: `${voice.gpt}|${voice.sovits}|${voice.promptText}`,
      text,
    });
    const cached = await findTtsCache(key, cacheDir());
    if (cached) {
      if (current !== generation) {
        throw createAbortError();
      }
      await play(cached);
      return;
    }
    const baseName = `gptsovits-${randomUUID()}`;
    const rawPath = path.join(tempDir(), `${baseName}-raw.wav`);
    const volumePath = path.join(tempDir(), `${baseName}.wav`);
    try {
      let audio: Buffer;
      try {
        audio = await synthesizeGptSovitsWav(
          {
            text,
            voice: '',
            speed,
            text_lang: voice.textLang || 'zh',
          },
          90_000,
        );
      } catch (error) {
        throw new TtsEngineError(
          'LOCAL_TTS_FAILED',
          `GPT-SoVITS 合成失败：${toErrorMessage(error)}`,
          error,
        );
      }
      if (current !== generation) {
        throw createAbortError();
      }
      await fs.promises.writeFile(rawPath, audio);
      await applyWavVolume(rawPath, volumePath, profile.volume);
      if (current !== generation) {
        throw createAbortError();
      }
      // info 直接播放刚生成的音频，同时并行导出缓存
      const exportPromise = storeTtsCache(
        key,
        volumePath,
        cacheDir(),
        policy.limitBytes,
      ).catch(() => null);
      try {
        await play(volumePath);
      } finally {
        await exportPromise;
      }
    } finally {
      for (const file of [rawPath, volumePath]) {
        try {
          await fs.promises.unlink(file);
        } catch {
          // info 文件未创建或已清理
        }
      }
    }
  };

  return {
    /** 生成并播放一段文本 */
    async speak(context: TtsSpeakContext): Promise<void> {
      const text = context.text.trim();
      if (!text) {
        return;
      }
      const { profile } = context;
      const model = profile.localTtsModel;
      if (model === 'kokoro') {
        await kokoroTtsEngine.speak(context);
        return;
      }
      const current = generation + 1;
      generation = current;
      // info 缓存策略：系统设置开启时命中缓存直接播放
      const policy = cachePolicy();
      if (model === 'gptsovits') {
        if (!(await isReady(model))) {
          throw new TtsEngineError('LOCAL_TTS_NOT_READY', 'GPT-SoVITS 尚未配置可用音色');
        }
        if (policy.enabled) {
          await speakGptSovitsCached(context, current, policy);
          return;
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
      const cacheKey = policy.enabled
        ? buildTtsCacheKey({
            engine: 'local',
            model,
            voice: profile.localTtsVoice,
            rate: profile.rate,
            volume: profile.volume,
            text,
          })
        : '';
      const cached = policy.enabled
        ? await findTtsCache(cacheKey, cacheDir())
        : null;
      if (cached) {
        if (current !== generation) {
          throw createAbortError();
        }
        await play(cached);
        return;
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
        if (current !== generation) {
          throw createAbortError();
        }
        // info 直接播放刚生成的音频，同时并行导出缓存
        const exportPromise =
          policy.enabled
            ? storeTtsCache(
                cacheKey,
                playbackPath,
                cacheDir(),
                policy.limitBytes,
              ).catch(() => null)
            : null;
        try {
          await play(playbackPath);
        } finally {
          await exportPromise;
        }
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
      kokoroTtsEngine.stop();
      void stopGptSovitsPlayback();
    },
  };
}

/** 进程级本地模型引擎 */
export const localTtsEngine = createLocalTtsEngine();
