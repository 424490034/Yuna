/**
 * 图片生成运行时桥接
 * 通过 OpenClaw plugin-sdk 的真实运行时执行 provider 列表和测试生成
 *
 * 采用模块缓存（单例模式）避免重复 import 导致的死锁。
 * 使用 getImageMetadata 从 media-runtime 获取宽高，比依赖 image 对象字段更健壮。
 */
import { Buffer } from 'node:buffer';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getOpenClawResolvedDir } from './paths';

/** 图片生成 provider 原始信息 */
interface RuntimeImageGenerationProvider {
  /** Provider ID */
  id?: unknown;
  /** Provider 名称 */
  label?: unknown;
  /** 默认模型 */
  defaultModel?: unknown;
  /** 模型列表 */
  models?: unknown;
  /** 能力描述 */
  capabilities?: unknown;
}

/** 图片生成 provider 展示行 */
export interface RuntimeImageGenerationProviderRow {
  /** Provider ID */
  id: string;
  /** Provider 名称 */
  label: string;
  /** 默认模型 */
  defaultModel: string;
  /** 是否已配置认证 */
  configured: boolean;
  /** 当前是否可用 */
  available: boolean;
  /** 是否为当前选中 provider */
  selected: boolean;
  /** 模型列表 */
  models: string[];
}

/** 生成图片输出 */
export interface RuntimeGeneratedImageOutput {
  /** 输出文件路径 */
  path: string;
  /** 输出 MIME 类型 */
  mimeType: string;
  /** 文件大小 */
  size: number;
  /** 图片宽度（通过 getImageMetadata 解析） */
  width?: number;
  /** 图片高度（通过 getImageMetadata 解析） */
  height?: number;
  /** 输出索引 */
  outputIndex?: number;
  /** 修订后的提示词 */
  revisedPrompt?: string;
}

/** 图片生成运行结果 */
export interface RuntimeImageGenerationResult {
  /** 是否成功 */
  ok: true;
  /** 能力名称 */
  capability: 'image.generate';
  /** 传输方式 */
  transport: 'local';
  /** 实际 provider */
  provider: string;
  /** 实际模型 */
  model: string;
  /** 运行尝试记录 */
  attempts: unknown[];
  /** 输出文件 */
  outputs: RuntimeGeneratedImageOutput[];
  /** 被忽略的覆盖参数 */
  ignoredOverrides: unknown[];
}

/** 图片生成运行时模块 */
interface ImageGenerationRuntimeModule {
  /** 生成图片 */
  generateImage: (params: {
    cfg: Record<string, unknown>;
    prompt: string;
    agentDir?: string;
    modelOverride?: string;
    count?: number;
    size?: string;
    timeoutMs?: number;
  }) => Promise<{
    images: Array<{ buffer: Buffer; mimeType: string; fileName?: string; revisedPrompt?: string }>;
    provider: string;
    model: string;
    attempts: unknown[];
    ignoredOverrides: unknown[];
  }>;
  /** 列出 provider */
  listRuntimeImageGenerationProviders: (params?: { config?: unknown }) => RuntimeImageGenerationProvider[];
}

/** 媒体保存模块 */
interface MediaStoreModule {
  /** 保存媒体 Buffer */
  saveMediaBuffer: (
    buffer: Buffer,
    mimeType: string,
    subdir?: string,
    maxBytes?: number,
    originalFilename?: string,
  ) => Promise<{ path: string; contentType: string; size: number }>;
}

/** 图片操作模块 */
interface ImageOpsModule {
  /** 获取图片元数据（宽高） */
  getImageMetadata: (buffer: Buffer) => Promise<{ width?: number; height?: number } | undefined>;
}

/** 模型输入模块 */
interface ModelInputModule {
  /** 解析 Agent 主模型值 */
  resolveAgentModelPrimaryValue: (model?: unknown) => string | undefined;
}

/** 图片生成运行参数 */
interface GenerateImageInProcessParams {
  /** OpenClaw 配置 */
  config: Record<string, unknown>;
  /** Agent 运行目录 */
  agentDir: string;
  /** 提示词 */
  prompt: string;
  /** 模型引用 */
  model: string;
  /** 超时时间 */
  timeoutMs: number;
  /** 图片尺寸 */
  size?: string;
}

/** 图片输出最大字节数 */
const GENERATED_IMAGE_MAX_BYTES = 25 * 1024 * 1024;

/* ── 模块缓存（单例模式，防止重复 import 导致死锁） ── */
let imageRuntimeModule: ImageGenerationRuntimeModule | null = null;
let mediaStoreModule: MediaStoreModule | null = null;
let imageOpsModule: ImageOpsModule | null = null;
let modelInputModule: ModelInputModule | null = null;

const OPENCLAW_IMAGE_GENERATION_RUNTIME = 'plugin-sdk/image-generation-runtime.js';
const OPENCLAW_MEDIA_STORE = 'plugin-sdk/media-store.js';
const OPENCLAW_MEDIA_RUNTIME = 'plugin-sdk/media-runtime.js';
const OPENCLAW_IMAGE_GENERATION_CORE = 'plugin-sdk/image-generation-core.js';

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 获取 OpenClaw dist 模块 URL */
function getOpenClawDistModuleUrl(relativePath: string): string {
  return pathToFileURL(join(getOpenClawResolvedDir(), 'dist', ...relativePath.split('/'))).href;
}

/** 加载图片生成运行时模块（单例缓存） */
async function loadImageGenerationRuntime(): Promise<ImageGenerationRuntimeModule> {
  if (!imageRuntimeModule) {
    const mod = await import(getOpenClawDistModuleUrl(OPENCLAW_IMAGE_GENERATION_RUNTIME)) as {
      generateImage: ImageGenerationRuntimeModule['generateImage'];
      listRuntimeImageGenerationProviders: ImageGenerationRuntimeModule['listRuntimeImageGenerationProviders'];
    };
    imageRuntimeModule = {
      generateImage: mod.generateImage,
      listRuntimeImageGenerationProviders: mod.listRuntimeImageGenerationProviders,
    };
  }
  return imageRuntimeModule;
}

/** 加载媒体保存模块（单例缓存） */
async function loadMediaStore(): Promise<MediaStoreModule> {
  if (!mediaStoreModule) {
    const mod = await import(getOpenClawDistModuleUrl(OPENCLAW_MEDIA_STORE)) as {
      saveMediaBuffer: MediaStoreModule['saveMediaBuffer'];
    };
    mediaStoreModule = { saveMediaBuffer: mod.saveMediaBuffer };
  }
  return mediaStoreModule;
}

/** 加载图片操作模块（单例缓存，获取宽高元数据） */
async function getImageOps(): Promise<ImageOpsModule> {
  if (!imageOpsModule) {
    const mod = await import(getOpenClawDistModuleUrl(OPENCLAW_MEDIA_RUNTIME)) as {
      getImageMetadata: ImageOpsModule['getImageMetadata'];
    };
    imageOpsModule = { getImageMetadata: mod.getImageMetadata };
  }
  return imageOpsModule;
}

/** 加载模型输入模块（单例缓存） */
async function getModelInputHelpers(): Promise<ModelInputModule> {
  if (!modelInputModule) {
    const mod = await import(getOpenClawDistModuleUrl(OPENCLAW_IMAGE_GENERATION_CORE)) as {
      resolveAgentModelPrimaryValue: ModelInputModule['resolveAgentModelPrimaryValue'];
    };
    modelInputModule = { resolveAgentModelPrimaryValue: mod.resolveAgentModelPrimaryValue };
  }
  return modelInputModule;
}

/** 从模型条目提取模型 ID */
function extractRuntimeModelId(model: unknown): string | null {
  if (typeof model === 'string' && model.trim()) return model.trim();
  if (isRecord(model) && typeof model.id === 'string' && model.id.trim()) return model.id.trim();
  return null;
}

/** 标准化 provider 模型列表 */
function normalizeRuntimeModels(models: unknown, fallback: string): string[] {
  const entries = Array.isArray(models) ? models : [];
  const normalized = entries
    .map((model) => extractRuntimeModelId(model))
    .filter((model): model is string => Boolean(model));
  return [...new Set(normalized.length > 0 ? normalized : [fallback].filter(Boolean))];
}

/** 标准化运行时 provider */
async function normalizeRuntimeProvider(
  provider: RuntimeImageGenerationProvider,
  selectedProviderId: string | null,
  isProviderConfigured: (providerId: string) => Promise<boolean>,
): Promise<RuntimeImageGenerationProviderRow | null> {
  const id = typeof provider.id === 'string' ? provider.id.trim() : '';
  if (!id) return null;

  const label = typeof provider.label === 'string' && provider.label.trim() ? provider.label.trim() : id;
  const defaultModel = typeof provider.defaultModel === 'string' && provider.defaultModel.trim()
    ? provider.defaultModel.trim()
    : '';
  const configured = await isProviderConfigured(id);

  return {
    id,
    label,
    defaultModel,
    configured,
    available: configured,
    selected: selectedProviderId === id,
    models: normalizeRuntimeModels(provider.models, defaultModel),
  };
}

/** 获取运行时图片生成 provider 列表 */
export async function listImageGenerationProvidersInProcess(params: {
  /** OpenClaw 配置 */
  config: Record<string, unknown>;
  /** 当前选中 provider */
  selectedProviderId: string | null;
  /** Provider 认证检查 */
  isProviderConfigured: (providerId: string) => Promise<boolean>;
}): Promise<RuntimeImageGenerationProviderRow[]> {
  const runtime = await loadImageGenerationRuntime();
  const providers = runtime.listRuntimeImageGenerationProviders({ config: params.config });
  const rows = await Promise.all(
    providers.map((provider) => normalizeRuntimeProvider(provider, params.selectedProviderId, params.isProviderConfigured)),
  );
  return rows.filter((row): row is RuntimeImageGenerationProviderRow => Boolean(row));
}

/** 在主进程内执行图片生成 */
export async function generateImageInProcess(
  params: GenerateImageInProcessParams,
): Promise<RuntimeImageGenerationResult> {
  const { generateImage } = await loadImageGenerationRuntime();
  const { saveMediaBuffer } = await loadMediaStore();
  const { getImageMetadata } = await getImageOps();

  const result = await generateImage({
    cfg: params.config,
    prompt: params.prompt,
    agentDir: params.agentDir,
    modelOverride: params.model,
    count: 1,
    size: params.size ?? '1024x1024',
    timeoutMs: params.timeoutMs,
  });

  const outputs = await Promise.all(result.images.map(async (image, index) => {
    const saved = await saveMediaBuffer(
      image.buffer,
      image.mimeType,
      'generated',
      GENERATED_IMAGE_MAX_BYTES,
      image.fileName,
    );
    const metadata = await getImageMetadata(image.buffer).catch(() => undefined);
    return {
      path: saved.path,
      mimeType: saved.contentType,
      size: saved.size,
      width: metadata?.width,
      height: metadata?.height,
      revisedPrompt: image.revisedPrompt,
      outputIndex: index,
    };
  }));

  return {
    ok: true,
    capability: 'image.generate',
    transport: 'local',
    provider: result.provider,
    model: result.model,
    attempts: result.attempts,
    outputs,
    ignoredOverrides: result.ignoredOverrides,
  };
}

/** 从配置中解析图片生成主模型引用 */
export async function resolveImageGenerationPrimaryFromConfig(
  imageGenerationModel: unknown,
): Promise<string | undefined> {
  const { resolveAgentModelPrimaryValue } = await getModelInputHelpers();
  return resolveAgentModelPrimaryValue(imageGenerationModel);
}
