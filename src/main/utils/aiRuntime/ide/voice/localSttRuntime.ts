/**
 * localSttRuntime - 本地 Whisper 语音转写运行时
 *
 * 依赖契约（并行线，当前可能未落地；缺失时视为未就绪并回退云端）：
 * - src/shared/ide/localVoiceModels.ts：LOCAL_STT_MODELS / DEFAULT_LOCAL_STT_TIER / LocalSttTier
 * - src/main/utils/aiRuntime/inference/localModelPaths.ts：STT_MODELS_DIR
 * - src/main/utils/aiRuntime/inference/LocalSttDownloadService.ts：isSttModelReady / getCachedSttPipeline
 *
 * 解码统一转 16kHz 单声道 f32le PCM；推理同刻最多 1 个，避免 onnxruntime 抢占。
 */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import {
  DEFAULT_LOCAL_STT_TIER,
  type LocalSttTier,
} from '../../../../../shared/ide/voiceSttSettings';
import { decodeToPcm, extractText, readPcm, resolveLanguage } from './localSttAudio';
import {
  isTransformersResolvable,
  loadContractPipeline,
  resolveLocalSttContract,
  type LocalSttContract,
  type SttPipeline,
} from './localSttContract';
import { LocalSttError, toErrorMessage } from './localSttErrors';

export {
  LocalSttError,
  type LocalSttErrorCode,
} from './localSttErrors';
export type { LocalSttContract, SttPipeline } from './localSttContract';

/** 本地转写入参 */
export interface TranscribeLocalSttOptions {
  /** 模型档位 */
  tier: LocalSttTier;
  /** 语言（auto/空=自动） */
  language?: string;
}

/** 运行时构造参数（测试可注入替身） */
export interface LocalSttRuntimeOptions {
  /** 契约适配层（缺省动态解析；显式 null 表示未就绪） */
  contract?: LocalSttContract | null;
  /** 推理模块是否可加载 */
  isModuleAvailable?: () => boolean;
  /** 管线加载器 */
  loadPipeline?: (tier: LocalSttTier) => Promise<SttPipeline>;
  /** 临时目录 */
  tempDir?: () => string;
}

/** 运行时能力 */
export interface LocalSttRuntime {
  /** 指定档位是否可用 */
  isAvailable(tier: LocalSttTier): boolean;
  /** 本地转写 */
  transcribe(audioPath: string, opts: TranscribeLocalSttOptions): Promise<string>;
}

/**
 * 创建本地转写运行时
 * @param options 注入替身（测试用）
 * @returns 运行时能力
 */
export function createLocalSttRuntime(
  options: LocalSttRuntimeOptions = {},
): LocalSttRuntime {
  const contract = options.contract === undefined ? resolveLocalSttContract() : options.contract;
  const isModuleAvailable = options.isModuleAvailable ?? isTransformersResolvable;
  const tempDir = options.tempDir ?? (() => app.getPath('temp'));
  const pipelineCache = new Map<LocalSttTier, Promise<SttPipeline>>();
  let inferenceTail: Promise<unknown> = Promise.resolve();

  /** 加载管线（优先注入替身，其次契约缓存/transformers） */
  const loadPipeline = (tier: LocalSttTier): Promise<SttPipeline> => {
    if (options.loadPipeline) {
      return options.loadPipeline(tier);
    }
    if (!contract) {
      return Promise.reject(
        new LocalSttError('LOCAL_STT_NOT_READY', '本地语音模型契约未就绪'),
      );
    }
    return loadContractPipeline(contract, tier);
  };

  /** 获取管线（按档位缓存，失败后允许重试） */
  const getPipeline = (tier: LocalSttTier): Promise<SttPipeline> => {
    const cached = pipelineCache.get(tier);
    if (cached) {
      return cached;
    }
    const pending = loadPipeline(tier);
    pipelineCache.set(tier, pending);
    pending.catch(() => pipelineCache.delete(tier));
    return pending;
  };

  /** 互斥队列：同一时刻最多 1 个本地推理 */
  const runExclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const run = inferenceTail.then(task, task);
    inferenceTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  /** 就绪标记 + 推理模块可加载 */
  const isAvailable = (tier: LocalSttTier): boolean => {
    if (!contract || !isModuleAvailable()) {
      return false;
    }
    try {
      return contract.isSttModelReady(tier);
    } catch {
      return false;
    }
  };

  return {
    isAvailable,
    /** 本地转写：解码 -> 互斥推理 -> 文本归一化 */
    async transcribe(audioPath: string, opts: TranscribeLocalSttOptions): Promise<string> {
      if (!contract || !isAvailable(opts.tier)) {
        throw new LocalSttError(
          'LOCAL_STT_NOT_READY',
          `本地语音模型 ${opts.tier} 未就绪`,
        );
      }
      const outputPath = path.join(tempDir(), `local-stt-${randomUUID()}.pcm`);
      try {
        let pcm: Float32Array;
        try {
          await decodeToPcm(audioPath, outputPath);
          pcm = await readPcm(outputPath);
        } catch (error) {
          throw new LocalSttError(
            'LOCAL_STT_DECODE_FAILED',
            `音频解码失败：${toErrorMessage(error)}`,
            error,
          );
        }
        try {
          const pipeline = await getPipeline(opts.tier);
          const language = resolveLanguage(opts.language);
          const result = await runExclusive(() =>
            pipeline(pcm, {
              language,
              task: 'transcribe',
              chunk_length_s: 30,
            }),
          );
          return extractText(result).trim();
        } catch (error) {
          if (error instanceof LocalSttError) {
            throw error;
          }
          throw new LocalSttError(
            'LOCAL_STT_FAILED',
            `本地推理失败：${toErrorMessage(error)}`,
            error,
          );
        }
      } finally {
        try {
          await fs.promises.unlink(outputPath);
        } catch {
          // info 临时文件已被清理或从未创建
        }
      }
    },
  };
}

/** 默认运行时（进程级复用） */
const defaultRuntime = createLocalSttRuntime();

/** 指定档位本地模型是否可用 */
export function isLocalSttAvailable(tier: LocalSttTier = DEFAULT_LOCAL_STT_TIER): boolean {
  return defaultRuntime.isAvailable(tier);
}

/** 使用本地模型转写音频 */
export function transcribeWithLocalStt(
  audioPath: string,
  opts: TranscribeLocalSttOptions,
): Promise<string> {
  return defaultRuntime.transcribe(audioPath, opts);
}
