/**
 * localSttContract - 并行线本地 STT 基建的只读适配层
 *
 * 依赖契约（缺失时视为未就绪）：
 * - src/shared/ide/localVoiceModels.ts：LOCAL_STT_MODELS
 * - src/main/utils/aiRuntime/inference/localModelPaths.ts：STT_MODELS_DIR
 * - src/main/utils/aiRuntime/inference/LocalSttDownloadService.ts：isSttModelReady / getCachedSttPipeline
 */

import { createRequire } from 'node:module';
import path from 'node:path';
import { app } from 'electron';
import * as localModelPaths from '../../inference/localModelPaths';
import type { LocalSttTier } from '../../../../../shared/ide/voiceSttSettings';
import { LocalSttError } from './localSttErrors';
import { isRecord } from './localSttAudio';

/** 推理管线（transformers.js ASR pipeline 的最小可调用形状） */
export type SttPipeline = (
  audio: Float32Array,
  options: Record<string, unknown>,
) => Promise<unknown>;

/** 并行线契约适配层 */
export interface LocalSttContract {
  /** 模型是否就绪 */
  isSttModelReady(tier: LocalSttTier): boolean;
  /** 获取缓存的推理管线（无缓存返回 null） */
  getCachedSttPipeline(tier: LocalSttTier): SttPipeline | null | Promise<SttPipeline | null>;
  /** 模型仓库名 */
  getModelRepo(tier: LocalSttTier): string;
  /** 模型缓存目录 */
  getModelsDir(): string;
}

/** transformers.js 模块最小形状 */
interface TransformersModule {
  pipeline: (
    task: string,
    repo: string,
    options: Record<string, unknown>,
  ) => Promise<SttPipeline>;
}

/** LocalSttDownloadService 契约形状 */
interface SttServiceModule {
  isSttModelReady?: (tier: LocalSttTier) => boolean;
  getCachedSttPipeline?: (tier: LocalSttTier) => SttPipeline | null | Promise<SttPipeline | null>;
}

/** localVoiceModels 契约形状 */
interface LocalVoiceModelsModule {
  LOCAL_STT_MODELS?: unknown;
}

/** 读取项目 require（npm 包从项目根解析） */
function projectRequire(): ReturnType<typeof createRequire> {
  let base = process.cwd();
  try {
    base = app.getAppPath();
  } catch {
    // info 非 Electron 环境回退当前工作目录
  }
  return createRequire(path.join(base, 'package.json'));
}

/** 读取源码相对模块（缺失时返回 null） */
function sourceRequire<T>(specifier: string): T | null {
  try {
    return createRequire(__filename)(specifier) as T;
  } catch {
    return null;
  }
}

/** transformers.js 是否可解析 */
export function isTransformersResolvable(): boolean {
  try {
    projectRequire().resolve('@huggingface/transformers');
    return true;
  } catch {
    return false;
  }
}

/** 加载 transformers.js（缺失返回 null） */
function loadTransformers(): TransformersModule | null {
  try {
    return projectRequire()('@huggingface/transformers') as TransformersModule;
  } catch {
    return null;
  }
}

/** 解析模型仓库名（兼容对象/数组两种契约形状） */
function readModelRepo(models: LocalVoiceModelsModule | null, tier: LocalSttTier): string {
  const raw = models?.LOCAL_STT_MODELS;
  if (Array.isArray(raw)) {
    const found = raw.find((item) => isRecord(item) && item.tier === tier);
    if (isRecord(found) && typeof found.repo === 'string') {
      return found.repo;
    }
  } else if (isRecord(raw)) {
    const entry = raw[tier];
    if (typeof entry === 'string') {
      return entry;
    }
    if (isRecord(entry) && typeof entry.repo === 'string') {
      return entry.repo;
    }
  }
  return `Xenova/whisper-${tier}`;
}

/** 解析模型缓存目录（静态读取契约，缺失时按 local-models/stt 约定推算） */
function readModelsDir(): string {
  const contractDir = (localModelPaths as { STT_MODELS_DIR?: unknown }).STT_MODELS_DIR;
  if (typeof contractDir === 'string' && contractDir) {
    return contractDir;
  }
  try {
    return path.join(app.getPath('userData'), 'local-models', 'stt');
  } catch {
    return path.join(process.cwd(), 'local-models', 'stt');
  }
}

/** 动态解析并行线契约（任一依赖缺失视为未就绪） */
export function resolveLocalSttContract(): LocalSttContract | null {
  const service = sourceRequire<SttServiceModule>('../../inference/LocalSttDownloadService');
  if (
    !service ||
    typeof service.isSttModelReady !== 'function' ||
    typeof service.getCachedSttPipeline !== 'function'
  ) {
    return null;
  }
  const models = sourceRequire<LocalVoiceModelsModule>('../../../../../shared/ide/localVoiceModels');
  const modelsDir = readModelsDir();
  return {
    isSttModelReady: service.isSttModelReady,
    getCachedSttPipeline: service.getCachedSttPipeline,
    getModelRepo: (tier) => readModelRepo(models, tier),
    getModelsDir: () => modelsDir,
  };
}

/** 加载管线：优先复用契约缓存，其次 transformers.js pipeline */
export async function loadContractPipeline(
  contract: LocalSttContract,
  tier: LocalSttTier,
): Promise<SttPipeline> {
  const cached = await contract.getCachedSttPipeline(tier);
  if (cached) {
    return cached;
  }
  const transformers = loadTransformers();
  if (!transformers) {
    throw new LocalSttError('LOCAL_STT_NOT_READY', 'transformers 推理模块不可加载');
  }
  return transformers.pipeline('automatic-speech-recognition', contract.getModelRepo(tier), {
    dtype: 'q8',
    cache_dir: contract.getModelsDir(),
  });
}
