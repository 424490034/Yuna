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
import {
  awaitPcmStreamDrain,
  endPcmStream,
  hasPcmStreamClient,
  pushPcmStreamChunk,
  startPcmStream,
  stopPcmStream,
} from '../pcmStreamHub';
import { EDGE_TTS_TIMEOUT_MS, synthesizeEdgeAudio } from './edgeProtocol';
import { PreparedAudioCache } from './preparedAudioCache';
import { decodePcmWav } from './ttsWav';
import {
  streamTtsAudioToPcm,
  TtsPcmStreamError,
  type PcmTranscoderFactory,
} from './ttsPcmFrameStream';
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
  /** 帧级流式合成（缺省仅在真实网络合成时启用；测试注入 synthesize 时不启用） */
  streamSynthesize?: (
    text: string,
    voice: string,
    rate: number | null | undefined,
    onChunk: (chunk: Buffer) => void,
  ) => Promise<void>;
  /** 帧级转码器工厂（缺省 ffmpeg s16le；测试可注入） */
  createPcmTranscoder?: PcmTranscoderFactory;
  /** 连续 PCM 通道能力（缺省使用进程级中枢；stop 用于即时清空渲染层队列） */
  pcmStream?: {
    /** 是否存在订阅者 */
    hasClient?: () => boolean;
    /** 开始流 */
    start?: (sampleRate: number) => boolean;
    /** 推送分片 */
    push?: (samples: Float32Array) => boolean;
    /** 结束流 */
    end?: () => void;
    /** 立即停止并清空渲染层队列 */
    stop?: () => void;
  };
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
  // info 并发会话集合：播放中段与预取段同时存在，stop 时必须全部中断，单个槽位会漏掉另一路
  const activeAborts = new Set<(error: Error) => void>();
  let aborted = false;
  // info 预合成双缓冲：播放当前段期间提前合成下一段，消除段间等待（用户关闭磁盘缓存时同样生效）
  const prepared = new PreparedAudioCache();

  /** 解析音频指纹（音色/语速/音量/文本；磁盘缓存与内存预取共用同一口径） */
  const buildFingerprint = (context: TtsSpeakContext): string =>
    buildTtsCacheKey({
      engine: 'edge',
      voice: context.profile.edgeVoice || FALLBACK_VOICE,
      rate: context.profile.rate,
      volume: context.profile.volume,
      text: context.text.trim(),
    });

  const synthesize =
    deps.synthesize ??
    ((text: string, voice: string, rate?: number | null) => {
      /** 本次会话的中断函数（会话建立后登记，结算时注销） */
      let abort: ((error: Error) => void) | null = null;
      return synthesizeEdgeAudio(
        text,
        voice,
        {
          timeoutMs,
          onSession: (session) => {
            abort = session.abort;
            activeAborts.add(session.abort);
          },
          onSettled: () => {
            if (abort) {
              activeAborts.delete(abort);
            }
          },
        },
        rate,
      );
    });

  // info 帧级流式合成：仅在真实网络合成可用时启用；注入替身（测试）保持整段路径
  const streamSynthesize =
    deps.streamSynthesize ??
    (deps.synthesize
      ? undefined
      : (text: string, voice: string, rate: number | null | undefined, onChunk: (chunk: Buffer) => void) => {
          /** 本次会话的中断函数 */
          let abort: ((error: Error) => void) | null = null;
          return synthesizeEdgeAudio(
            text,
            voice,
            {
              timeoutMs,
              onAudioChunk: onChunk,
              onSession: (session) => {
                abort = session.abort;
                activeAborts.add(session.abort);
              },
              onSettled: () => {
                if (abort) {
                  activeAborts.delete(abort);
                }
              },
            },
            rate,
          ).then(() => undefined);
        });

  /**
   * 合成一段音频并转为播放可用的 wav（含音量处理），返回 wav 临时文件路径
   * @param context 朗读上下文
   * @returns wav 路径（调用方负责清理）
   */
  const renderSpeechFile = async (context: TtsSpeakContext): Promise<string> => {
    const text = context.text.trim();
    const voice = context.profile.edgeVoice || FALLBACK_VOICE;
    const base = path.join(tempDir(), `edge-tts-${randomUUID()}`);
    const mp3Path = `${base}.mp3`;
    const wavPath = `${base}.wav`;
    let audio: Buffer;
    try {
      audio = await synthesize(text, voice, context.profile.rate);
    } catch (error) {
      if (error instanceof TtsEngineError) {
        throw error;
      }
      throw new TtsEngineError(
        'EDGE_TTS_FAILED',
        `Edge 语音合成失败：${toErrorMessage(error)}`,
        error,
      );
    }
    try {
      await fs.promises.writeFile(mp3Path, audio);
      await convert(mp3Path, wavPath, context.profile.volume);
    } catch (error) {
      throw new TtsEngineError(
        'EDGE_TTS_FAILED',
        `Edge 音频转码失败：${toErrorMessage(error)}`,
        error,
      );
    } finally {
      await cleanupFiles([mp3Path]);
    }
    return wavPath;
  }

  /** 连续 PCM 通道能力（缺省使用进程级中枢） */
  const pcmStream = {
    hasClient: deps.pcmStream?.hasClient ?? hasPcmStreamClient,
    start: deps.pcmStream?.start ?? startPcmStream,
    push: deps.pcmStream?.push ?? pushPcmStreamChunk,
    end: deps.pcmStream?.end ?? endPcmStream,
    stop: deps.pcmStream?.stop ?? stopPcmStream,
  };

  /**
   * 等待渲染层连续流的排程播放完成（可被 stop 中断）
   * @param ms 估算播放时长（毫秒）
   */
  const waitStreamPlayback = (ms: number): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (aborted) {
        reject(createAbortError());
        return;
      }
      /** 估算时长耗尽即视为本段播完 */
      const timer = setTimeout(() => {
        activeAborts.delete(cancel);
        resolve();
      }, Math.max(0, ms));
      (timer as { unref?: () => void }).unref?.();
      /** 中断时立即结束等待 */
      const cancel = (error: Error): void => {
        clearTimeout(timer);
        activeAborts.delete(cancel);
        reject(error);
      };
      activeAborts.add(cancel);
    });

  /**
   * 播放一段已合成的 wav
   *
   * 有 PCM 订阅者时推送到渲染层 AudioContext 排程（片段间零间隙、避让更平滑），
   * 并等待估算播放时长以维持宿主串行语义；
   * 无订阅者、推送失败或推送后未能排程时回退本地 WAV 播放。
   * @param wavPath wav 文件路径
   */
  const playRendered = async (wavPath: string): Promise<void> => {
    if (pcmStream.hasClient()) {
      try {
        const buffer = await fs.promises.readFile(wavPath);
        const { samples, sampleRate } = decodePcmWav(buffer);
        if (samples.length > 0 && sampleRate > 0 && pcmStream.start(sampleRate)) {
          if (pcmStream.push(samples)) {
            pcmStream.end();
            // info 渲染层按时间线连续排程，这里等待本段时长即可保持串行且无进程空转
            await waitStreamPlayback((samples.length / sampleRate) * 1000);
            return;
          }
          pcmStream.end();
        }
      } catch (error) {
        // info 中断继续上抛，其余连续流异常回退本地 WAV 播放
        if (error instanceof TtsEngineError && error.code === 'TTS_ABORTED') {
          throw error;
        }
      }
    }
    await play(wavPath);
  };

  /**
   * 尝试帧级流式合成：边合成边转码推送，缩短首包时间。
   * @returns true 已接管播放；false 需回退整段 wav 路径
   */
  const tryStreamSpeech = async (context: TtsSpeakContext): Promise<boolean> => {
    if (!streamSynthesize || !pcmStream.hasClient()) {
      return false;
    }
    if (aborted) {
      throw createAbortError();
    }
    const text = context.text.trim();
    const voice = context.profile.edgeVoice || FALLBACK_VOICE;
    try {
      const result = await streamTtsAudioToPcm({
        synthesize: (onChunk) =>
          streamSynthesize(text, voice, context.profile.rate, onChunk),
        sink: {
          start: pcmStream.start,
          push: pcmStream.push,
          end: pcmStream.end,
          stop: pcmStream.stop,
          awaitDrain: awaitPcmStreamDrain,
        },
        ...(deps.createPcmTranscoder
          ? { createTranscoder: deps.createPcmTranscoder }
          : {}),
      });
      if (!result.started) {
        return false;
      }
      if (aborted) {
        throw createAbortError();
      }
      // info 渲染层按时间线连续排程：等待本段时长以维持宿主串行语义
      if (result.samples > 0) {
        await waitStreamPlayback((result.samples / 16_000) * 1000);
      }
      return true;
    } catch (error) {
      if (aborted) {
        throw createAbortError();
      }
      if (error instanceof TtsPcmStreamError && error.framesEmitted > 0) {
        // info 已发出部分帧：结束流并视为本轮完成，避免回退重播叠加
        return true;
      }
      if (error instanceof TtsEngineError && error.code === 'TTS_ABORTED') {
        throw error;
      }
      // info 未发帧：允许回退整段合成路径
      return false;
    }
  };

  return {
    /** 合成并播放一段文本 */
    async speak(context: TtsSpeakContext): Promise<void> {
      const text = context.text.trim();
      if (!text) {
        return;
      }
      aborted = false;
      const policy = cachePolicy();
      // info 指纹口径固定：磁盘缓存开关只影响是否落盘，不影响预取与命中判断
      const fingerprint = buildFingerprint(context);
      const cacheKey = policy.enabled ? fingerprint : '';
      // info 磁盘缓存命中：直接播放，跳过在线合成
      const cached = cacheKey ? await findTtsCache(cacheKey, cacheDir()) : null;
      if (cached) {
        if (aborted) {
          throw createAbortError();
        }
        await playRendered(cached);
        return;
      }
      // info 预合成命中：取走播放，无需等待在线合成（段间连贯的关键路径）
      let preparedHit = prepared.take(fingerprint);
      // info 预取仍在途时等同其完成后再取，避免同段被并发合成两次
      if (!preparedHit) {
        const inflight = prepared.pending(fingerprint);
        if (inflight) {
          await inflight.catch(() => undefined);
          preparedHit = prepared.take(fingerprint);
        }
      }
      if (preparedHit) {
        // info 预取产物同样写入磁盘缓存，供下次同文本直接命中；写盘与播放并行
        const exportPromise = cacheKey
          ? storeTtsCache(cacheKey, preparedHit.filePath, cacheDir(), policy.limitBytes).catch(
              () => null,
            )
          : null;
        try {
          if (aborted) {
            throw createAbortError();
          }
          await playRendered(preparedHit.filePath);
        } finally {
          if (exportPromise) {
            await exportPromise;
          }
          await cleanupFiles([preparedHit.filePath]);
        }
        return;
      }
      // info 帧级流式优先：有 PCM 订阅者时边合成边推送，失败再回退整段 wav
      if (await tryStreamSpeech(context)) {
        return;
      }
      const wavPath = await renderSpeechFile(context);
      if (aborted) {
        await cleanupFiles([wavPath]);
        throw createAbortError();
      }
      // info 直接播放刚生成的音频，同时并行导出缓存；导出失败不阻断播放
      const exportPromise = cacheKey
        ? storeTtsCache(cacheKey, wavPath, cacheDir(), policy.limitBytes).catch(() => null)
        : null;
      try {
        await playRendered(wavPath);
      } finally {
        await exportPromise;
        await cleanupFiles([wavPath]);
      }
    },
    /** 预合成一段文本（不播放）：为下一段提前准备音频，消除段间等待合成的静默 */
    async prepare(context: TtsSpeakContext): Promise<void> {
      const text = context.text.trim();
      if (!text) {
        return;
      }
      // info 指纹口径与 speak 命中一致（磁盘缓存关闭时同样以音频指纹预取）
      const key = buildFingerprint(context);
      // info 同文本已有在途预合成时直接复用，避免重复请求在线合成
      await prepared.runInflight(key, async () => {
        if (prepared.peek(key)) {
          return;
        }
        if (cachePolicy().enabled && (await findTtsCache(key, cacheDir()))) {
          return;
        }
        const epoch = prepared.epoch;
        const wavPath = await renderSpeechFile(context);
        // info 预取期间被中断或已换流：直接清理，避免临时文件滞留
        if (aborted || epoch !== prepared.epoch) {
          await cleanupFiles([wavPath]);
          return;
        }
        const size = await fs.promises
          .stat(wavPath)
          .then((stat) => stat.size)
          .catch(() => 0);
        const dropped = prepared.put(key, wavPath, size);
        await cleanupFiles(dropped.map((entry) => entry.filePath));
      }).catch(() => undefined);
    },
    /** 丢弃全部预合成产物（换流/中断时调用，避免临时文件与内存滞留） */
    discardPrepared(): void {
      const dropped = prepared.clear();
      void cleanupFiles(dropped.map((entry) => entry.filePath));
    },
    /** 中断连接与播放 */
    stop(): void {
      aborted = true;
      const abort = createAbortError();
      for (const cancel of activeAborts) {
        cancel(abort);
      }
      activeAborts.clear();
      this.discardPrepared?.();
      // info 连续流在渲染层排程，必须下发 stop 才能立即静音
      pcmStream.stop();
      stopPlayback();
    },
  };
}

/** 进程级 Edge 引擎 */
export const edgeTtsEngine = createEdgeTtsEngine();
