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
  ensureGptSovitsServer,
  stopGptSovitsPlayback,
  synthesizeGptSovitsWav,
} from '../../../inference/gptsovits/gptsovitsServer';
import { getDefaultGptSovitsVoice, getGptSovitsVoiceById } from '../../../inference/gptsovits/gptsovitsVoices';
import { getGptSovitsSettings } from '../../../inference/gptsovits/gptsovitsSettings';
import { isLocalTtsModelReady } from '../localTtsReadiness';
import { resolveTtsCachePolicy, type TtsCachePolicy } from '../ttsCachePolicy';
import { playWavFile, stopWavPlayback } from './playAudio';
import { kokoroTtsEngine } from './kokoroTtsEngine';
import { createDshTtsEngine } from './dshTtsEngine';
import { createDshTtsCloudEngine } from './dshTtsCloudEngine';

/** dsh 引擎进程级单例（无状态依赖，直接共享） */
const dshTtsEngine = createDshTtsEngine();

/** dsh 云端引擎进程级单例（凭据经 cordis deepseekAuth） */
const dshTtsCloudEngine = createDshTtsCloudEngine();
import { PreparedAudioCache } from './preparedAudioCache';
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
  // info 预合成双缓冲：播放当前段期间提前合成下一段，消除本地合成段间等待
  const prepared = new PreparedAudioCache();

  /**
   * 解析 GPT-SoVITS 会话参数（音色 + 生效语速 + 音频指纹）
   * 音色档案语义：profile.gptsovitsVoiceId 命中注册音色即用；悬空静默回落默认音色并 warn
   * @returns 会话参数（音色不可用时抛 LOCAL_TTS_NOT_READY）
   */
  const resolveGptSovitsSession = async (
    context: TtsSpeakContext,
  ): Promise<{ voiceId: string; textLang: string; speed: number; key: string }> => {
    // info 档案音色优先：命中即用；未指定或悬空回落默认音色
    let voice = context.profile.gptsovitsVoiceId
      ? await getGptSovitsVoiceById(context.profile.gptsovitsVoiceId)
      : null;
    if (!voice) {
      if (context.profile.gptsovitsVoiceId) {
        console.warn(
          `[tts] GPT-SoVITS 音色 ${context.profile.gptsovitsVoiceId} 不存在，回落默认音色`,
        );
      }
      voice = await getDefaultGptSovitsVoice();
    }
    if (!voice) {
      throw new TtsEngineError('LOCAL_TTS_NOT_READY', 'GPT-SoVITS 尚未配置可用音色');
    }
    const settings = getGptSovitsSettings();
    const tempo = rateToTempo(context.profile.rate);
    // info 服务默认语速 × 对称变速倍数，夹取到 0.5~2 倍
    const speed =
      tempo === null
        ? settings.speed
        : Math.min(2, Math.max(0.5, settings.speed * tempo));
    const key = buildTtsCacheKey({
      engine: 'gptsovits',
      model: 'gptsovits',
      voice: voice.id,
      rate: speed,
      volume: context.profile.volume,
      extra: `${voice.gpt}|${voice.sovits}|${voice.promptText}`,
      text: context.text.trim(),
    });
    return { voiceId: voice.id, textLang: voice.textLang || 'zh', speed, key };
  };

  /**
   * 合成 GPT-SoVITS 音频到临时 wav（不播放）
   * @returns 音频路径与缓存键（调用方负责清理文件）
   */
  const renderGptSovitsFile = async (
    context: TtsSpeakContext,
  ): Promise<{ path: string; key: string }> => {
    const { profile } = context;
    const text = context.text.trim();
    const { voiceId, textLang, speed, key } = await resolveGptSovitsSession(context);
    if (!(await ensureGptSovitsServer())) {
      throw new TtsEngineError('LOCAL_TTS_NOT_READY', 'GPT-SoVITS 服务未就绪');
    }
    const baseName = `gptsovits-${randomUUID()}`;
    const rawPath = path.join(tempDir(), `${baseName}-raw.wav`);
    const volumePath = path.join(tempDir(), `${baseName}.wav`);
    let audio: Buffer;
    try {
      audio = await synthesizeGptSovitsWav(
        {
          text,
          voice: voiceId,
          speed,
          text_lang: textLang,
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
    try {
      await fs.promises.writeFile(rawPath, audio);
      await applyWavVolume(rawPath, volumePath, profile.volume);
    } finally {
      try {
        await fs.promises.unlink(rawPath);
      } catch {
        // info 中间文件未创建或已清理
      }
    }
    return { path: volumePath, key };
  };
  /** GPT-SoVITS 播放路径：本地合成 → 音量处理 → 播放（磁盘/预取命中时跳过合成） */
  const speakGptSovitsCached = async (
    context: TtsSpeakContext,
    current: number,
    policy: TtsCachePolicy,
  ): Promise<void> => {
    const { key } = await resolveGptSovitsSession(context);
    if (!(await ensureGptSovitsServer())) {
      throw new TtsEngineError('LOCAL_TTS_NOT_READY', 'GPT-SoVITS 服务未就绪');
    }
    // info 磁盘缓存命中（开关关闭时跳过查询）：直接播放
    const cached = policy.enabled ? await findTtsCache(key, cacheDir()) : null;
    if (cached) {
      if (current !== generation) {
        throw createAbortError();
      }
      await play(cached);
      return;
    }
    // info 预合成命中：取走播放，跳过等待合成（段间连贯关键路径）
    let preparedHit = prepared.take(key);
    // info 预取仍在途时等同其完成后再取，避免同段被并发合成两次
    if (!preparedHit) {
      const inflight = prepared.pending(key);
      if (inflight) {
        await inflight.catch(() => undefined);
        preparedHit = prepared.take(key);
      }
    }
    if (preparedHit) {
      // info 预取产物同样写入磁盘缓存，供下次同文本直接命中；写盘与播放并行
      const exportPromise = policy.enabled
        ? storeTtsCache(key, preparedHit.filePath, cacheDir(), policy.limitBytes).catch(() => null)
        : null;
      try {
        if (current !== generation) {
          throw createAbortError();
        }
        await play(preparedHit.filePath);
      } finally {
        if (exportPromise) {
          await exportPromise;
        }
        try {
          await fs.promises.unlink(preparedHit.filePath);
        } catch {
          // info 已清理
        }
      }
      return;
    }
    const rendered = await renderGptSovitsFile(context);
    if (current !== generation) {
      try {
        await fs.promises.unlink(rendered.path);
      } catch {
        // info 已清理
      }
      throw createAbortError();
    }
    // info 直接播放刚生成的音频，缓存开启时并行导出
    const exportPromise = policy.enabled
      ? storeTtsCache(key, rendered.path, cacheDir(), policy.limitBytes).catch(() => null)
      : null;
    try {
      await play(rendered.path);
    } finally {
      if (exportPromise) {
        await exportPromise;
      }
      try {
        await fs.promises.unlink(rendered.path);
      } catch {
        // info 已清理
      }
    }
  };

  return {
    /** 预合成一段文本（不播放）：为下一段提前准备音频 */
    async prepare(context: TtsSpeakContext): Promise<void> {
      const text = context.text.trim();
      if (!text || context.profile.localTtsModel !== 'gptsovits') {
        return;
      }
      // info 会话（音色/语速/音量/文本）指纹：与 speak 命中口径一致
      const { key } = await resolveGptSovitsSession(context);
      // info 代次：中断清空后在途预取不得写入新缓存
      const epoch = prepared.epoch;
      // info 同文本已有在途预合成时直接复用，避免重复占用推理
      await prepared
        .runInflight(key, async () => {
          // info 磁盘已缓存则无需再合成
          if (await findTtsCache(key, cacheDir())) {
            return;
          }
          const rendered = await renderGptSovitsFile(context);
          // info 期间被中断：丢弃产物
          if (epoch !== prepared.epoch) {
            await fs.promises.unlink(rendered.path).catch(() => undefined);
            return;
          }
          // info 已预取过同文本则丢弃本次重复产物
          if (prepared.peek(key)) {
            await fs.promises.unlink(rendered.path).catch(() => undefined);
            return;
          }
          const size = await fs.promises
            .stat(rendered.path)
            .then((stat) => stat.size)
            .catch(() => 0);
          for (const entry of prepared.put(key, rendered.path, size)) {
            await fs.promises.unlink(entry.filePath).catch(() => undefined);
          }
        })
        .catch(() => undefined);
    },
    /** 丢弃全部预合成产物 */
    discardPrepared(): void {
      for (const entry of prepared.clear()) {
        void fs.promises.unlink(entry.filePath).catch(() => undefined);
      }
    },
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
      // info dsh 档：dsh Matcha 本地模型（独立引擎实例，不经 transformers pipeline）
      if (model === 'dsh-matcha') {
        await dshTtsEngine.speak(context);
        return;
      }
      // info dsh 云端档：官方 deepseek TTS 支撑（/v1/tools/tts PCM），凭据走 dsh 凭据链
      if (model === 'dsh-cloud') {
        await dshTtsCloudEngine.speak(context);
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
        // info 统一走「本地合成 + 本地播放」：服务端 /speak 自播会在下一段开始时
        // info SND_PURGE 掐掉上一段（多段朗读只剩开头），且无法被本地预取与避让
        await speakGptSovitsCached(context, current, policy);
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
      dshTtsEngine.stop();
      dshTtsCloudEngine.stop();
      void stopGptSovitsPlayback();
      // info 中断时丢弃预合成产物，避免临时文件与内存滞留
      for (const entry of prepared.clear()) {
        void fs.promises.unlink(entry.filePath).catch(() => undefined);
      }
    },
  };
}

/** 进程级本地模型引擎 */
export const localTtsEngine = createLocalTtsEngine();
