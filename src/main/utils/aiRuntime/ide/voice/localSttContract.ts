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
import { LOCAL_STT_MODELS } from '../../../../../shared/ide/localVoiceModels';
import type { LocalSttTier } from '../../../../../shared/ide/voiceSttSettings';
import {
  getCachedSttPipeline,
  isSttModelReady,
} from '../../inference/LocalSttDownloadService';
import { STT_MODELS_DIR } from '../../inference/localModelPaths';
import { LocalSttError } from './localSttErrors';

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
  /** 运行环境 */
  env: {
    /** 是否允许远程下载 */
    allowRemoteModels: boolean;
    /** 缓存目录 */
    cacheDir: string | null;
  };
  /** pipeline 工厂 */
  pipeline: (
    task: string,
    repo: string,
    options: Record<string, unknown>,
  ) => Promise<SttPipeline>;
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

/** 解析本地 STT 契约（静态导入，避免打包后相对路径失效） */
export function resolveLocalSttContract(): LocalSttContract {
  return {
    isSttModelReady,
    getCachedSttPipeline: (tier) => getCachedSttPipeline(tier) ?? null,
    getModelRepo: (tier) => LOCAL_STT_MODELS[tier].repo,
    getModelsDir: () => STT_MODELS_DIR,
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
  // info 本地模型已就绪时禁止远程下载，避免离线文件被判缺失后回退网络并阻塞转写
  const previousAllowRemote = transformers.env.allowRemoteModels;
  const previousCacheDir = transformers.env.cacheDir;
  transformers.env.allowRemoteModels = false;
  transformers.env.cacheDir = contract.getModelsDir();
  try {
    return await transformers.pipeline('automatic-speech-recognition', contract.getModelRepo(tier), {
      dtype: 'q8',
      cache_dir: contract.getModelsDir(),
    });
  } finally {
    transformers.env.allowRemoteModels = previousAllowRemote;
    transformers.env.cacheDir = previousCacheDir;
  }
}
