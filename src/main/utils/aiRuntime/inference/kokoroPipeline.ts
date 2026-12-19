// info Kokoro 本地神经语音 pipeline 适配
// info 复用 kokoro-js 自带的 transformers/onnx 运行时，模型权重落本地语音模型目录

import { createRequire } from 'node:module';
import {
  LOCAL_TTS_MODELS,
  type LocalTtsModelId,
} from '../../../../shared/ide/localVoiceModels';
import { resolveKokoroVoice, rateToKokoroSpeed } from '../../../../shared/ide/kokoroVoice';
import { TtsEngineError, toErrorMessage } from '../ide/voice/ttsEngines/types';
import { currentModelSource } from './modelSource';
import { createAria2Fetch } from '../downloadCenter/aria2Fetch';
import { createDownloadGroup, getDownloadGroup } from '../downloadCenter/downloadGroup';
import { downloadFetch } from './downloadFetch';
import type { VoiceProgressHandler } from './localVoicePipeline';

/** 主进程 require（用于加载 kokoro-js 及其自带的 transformers 运行时） */
const requireFromMain = createRequire(__filename);

/** Kokoro 合成器最小契约 */
export interface KokoroSynthesizer {
  /** 合成一段文本 */
  generate(text: string, options: { voice: string; speed: number }): Promise<unknown>;
}

/** Kokoro 模块最小契约 */
interface KokoroModule {
  /** 模型加载入口 */
  KokoroTTS: {
    from_pretrained(repo: string, options: Record<string, unknown>): Promise<unknown>;
  };
}

/** transformers 进度事件结构 */
interface KokoroProgress {
  status?: string;
  file?: string;
  loaded?: number;
  total?: number;
  progress?: number;
}

/** transformers 环境最小契约 */
interface KokoroTransformers {
  env: {
    cacheDir: string;
    allowRemoteModels: boolean;
    allowLocalModels: boolean;
    remoteHost: string;
    /** 自定义下载实现（接入下载中心后与 IDE 进度同口径） */
    fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  };
}

/** 加载参数 */
export interface KokoroPipelineParams {
  /** 模型标识 */
  id: LocalTtsModelId;
  /** 模型缓存目录 */
  cacheDir: string;
  /** 下载进度回调 */
  progress: VoiceProgressHandler;
  /** 中断信号 */
  signal: AbortSignal;
}

/** 判断未知值是否为合成器 */
function isKokoroSynthesizer(value: unknown): value is KokoroSynthesizer {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return typeof (value as { generate?: unknown }).generate === 'function';
}

/** 判断未知值是否为 Kokoro 模块 */
function isKokoroModule(value: unknown): value is KokoroModule {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = (value as { KokoroTTS?: { from_pretrained?: unknown } }).KokoroTTS;
  return Boolean(candidate) && typeof candidate?.from_pretrained === 'function';
}

/** 上报模型下载进度 */
function reportProgress(
  progress: VoiceProgressHandler,
  info: KokoroProgress,
  signal: AbortSignal,
): void {
  if (signal.aborted) {
    throw new Error('download cancelled');
  }
  let percent = 0;
  if (info.status === 'ready' || info.status === 'done') {
    percent = 100;
  } else if (typeof info.total === 'number' && info.total > 0) {
    percent = ((info.loaded ?? 0) / info.total) * 100;
  } else if (typeof info.progress === 'number') {
    percent = info.progress;
  }
  progress({
    status: 'downloading',
    percent: Math.max(0, Math.min(100, Math.round(percent))),
    loaded: info.loaded,
    total: info.total,
    file: info.file,
  });
}

/**
 * 加载 Kokoro 模块并配置其 transformers 缓存目录
 * @param cacheDir 模型缓存目录
 * @returns Kokoro 模块
 */
function loadKokoroModule(cacheDir: string): KokoroModule {
  const kokoroEntry = requireFromMain.resolve('kokoro-js');
  const fromKokoro = createRequire(kokoroEntry);
  // info kokoro-js 自带 transformers 版本与主仓版本不同，需按入口独立配置
  const transformers = fromKokoro('@huggingface/transformers') as KokoroTransformers;
  transformers.env.cacheDir = cacheDir;
  transformers.env.allowRemoteModels = true;
  transformers.env.allowLocalModels = false;
  transformers.env.remoteHost = currentModelSource().remoteHost;
  // 外层已有批次时沿用，独立加载时创建 TTS 批次
  const group =
    getDownloadGroup() ??
    createDownloadGroup({
      kind: 'local-model',
      source: 'ide.local-model.tts',
      title: '本地 TTS 模型下载',
    });
  // info 下载走下载中心，进度与下载列表一致；不可用时回退直连
  transformers.env.fetch = createAria2Fetch(downloadFetch, {
    source: 'ide.local-model.tts',
    group,
    requireDownloadCenter: true,
  });
  const loaded = fromKokoro(kokoroEntry) as unknown;
  if (!isKokoroModule(loaded)) {
    throw new TtsEngineError('LOCAL_TTS_FAILED', 'Kokoro 运行时不可用');
  }
  return loaded;
}

/**
 * 用已加载的合成器创建 pipeline
 * @param synthesizer Kokoro 合成器
 * @returns 可调用 pipeline
 */
export function createKokoroPipeline(
  synthesizer: KokoroSynthesizer,
): (text: string, options?: Record<string, unknown>) => Promise<unknown> {
  return (text, options) => {
    const voice = resolveKokoroVoice(options?.voice);
    const speed =
      typeof options?.speed === 'number'
        ? options.speed
        : rateToKokoroSpeed(null);
    return synthesizer.generate(text, { voice, speed });
  };
}

/** 判断是否为模型文件缺失错误 */
function isMissingModelError(error: unknown): boolean {
  const message = toErrorMessage(error).toLowerCase();
  return (
    message.includes('could not locate') ||
    message.includes('no such file') ||
    message.includes('not found in cache')
  );
}

/**
 * 加载 Kokoro TTS pipeline（首次加载会下载模型权重）
 * @param params 加载参数
 * @returns 可调用 pipeline
 */
export async function loadKokoroTtsPipeline(
  params: KokoroPipelineParams,
): Promise<(text: string, options?: Record<string, unknown>) => Promise<unknown>> {
  const spec = LOCAL_TTS_MODELS[params.id];
  if (spec.backend !== 'kokoro') {
    throw new TtsEngineError('LOCAL_TTS_FAILED', `模型 ${params.id} 不是 Kokoro 后端`);
  }
  if (params.signal.aborted) {
    throw new Error('download cancelled');
  }
  const kokoroModule = loadKokoroModule(params.cacheDir);
  try {
    const synthesizer = await kokoroModule.KokoroTTS.from_pretrained(spec.repo, {
      dtype: 'q8',
      device: 'cpu',
      progress_callback: (info: KokoroProgress) =>
        reportProgress(params.progress, info, params.signal),
    });
    if (params.signal.aborted) {
      throw new Error('download cancelled');
    }
    if (!isKokoroSynthesizer(synthesizer)) {
      throw new TtsEngineError('LOCAL_TTS_FAILED', 'Kokoro 未返回可用合成器');
    }
    return createKokoroPipeline(synthesizer);
  } catch (error) {
    if (error instanceof TtsEngineError) {
      throw error;
    }
    if (isMissingModelError(error)) {
      throw new TtsEngineError(
        'LOCAL_TTS_NOT_READY',
        'Kokoro 未安装：模型权重缺失，请先下载 Kokoro-82M',
        error,
      );
    }
    throw new TtsEngineError(
      'LOCAL_TTS_FAILED',
      `Kokoro 模型加载失败：${toErrorMessage(error)}`,
      error,
    );
  }
}
