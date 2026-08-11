import { mutateOpenClawConfig } from '../gateway/config-delivery';
import { readOpenClawConfig } from './channel-config';
import {
  getProviderApiKeyFromOpenClaw,
  readOpenAiCompatibleImageRelayState,
  syncOpenAiCompatibleImageRelay,
} from './openclaw-auth';
import { ensureClawXOpenAiImagePluginInstalled } from './plugin-install';
import { expandPath } from './paths';
import { listAgentsSnapshot, listAgentsSnapshotFromConfig } from './agent-config';
import type { AgentSummary } from './agent-config';
import {
  CLAWX_OPENAI_IMAGE_DEFAULT_MODEL,
  CLAWX_OPENAI_IMAGE_PROVIDER_KEY,
} from './openclaw-image-relay-constants';
import {
  generateImageInProcess,
  listImageGenerationProvidersInProcess,
} from './openclaw-image-generation-runtime';
import type {
  RuntimeImageGenerationProviderRow,
  RuntimeImageGenerationResult,
} from './openclaw-image-generation-runtime';

/** 图片生成模型配置 */
interface ImageGenerationModelConfig {
  primary: string | null;
  fallbacks: string[];
  timeoutMs: number | null;
}

/** OpenAI 兼容图片 relay 配置 */
interface OpenAiImageRelayConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
  providerKey?: string;
  apiKeyConfigured: boolean;
}

/** 图片生成设置快照 */
export interface ImageGenerationSettingsSnapshot {
  config: ImageGenerationModelConfig;
  autoProviderFallback: boolean;
  defaultAgentId: string;
  openAiRelay: OpenAiImageRelayConfig;
}

/** 图片生成状态检查结果 */
export interface ImageGenerationStatusResult {
  available: boolean;
  reason?: string;
  pluginVersion?: string;
}

/** 图片生成 provider 行 */
type ImageGenerationProviderRow = RuntimeImageGenerationProviderRow;

/** 图片生成测试结果 */
export interface ImageGenerationTestResult {
  success: boolean;
  agentId: string;
  command: string;
  durationMs: number;
  error?: string;
  result?: RuntimeImageGenerationResult;
}

/** 图片生成测试默认提示词 */
const DEFAULT_TEST_PROMPT = 'A small watercolor illustration of a red panda reading a book';

/** 图片生成测试默认尺寸 */
const DEFAULT_TEST_IMAGE_SIZE = '1024x1024';

/** 图片生成测试默认超时时间 */
const DEFAULT_TEST_TIMEOUT_MS = 120_000;

/** 图片生成测试最大超时时间 */
const IMAGE_GEN_UI_TEST_MAX_TIMEOUT_MS = 120_000;

/** Agent 模型配置写入形状 */
type AgentModelConfigShape = {
  primary?: string;
  fallbacks?: string[];
  timeoutMs?: number;
  [key: string]: unknown;
};

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 标准化模型引用 */
function normalizeModelRef(raw: unknown): string | null {
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim();
  }
  return null;
}

/** 解析图片生成模型配置 */
function parseImageGenerationModelConfig(raw: unknown): ImageGenerationModelConfig {
  if (typeof raw === 'string') {
    return { primary: normalizeModelRef(raw), fallbacks: [], timeoutMs: null };
  }

  if (!isRecord(raw)) {
    return { primary: null, fallbacks: [], timeoutMs: null };
  }

  const primary = normalizeModelRef(raw.primary);
  const fallbacks = Array.isArray(raw.fallbacks)
    ? raw.fallbacks
      .map((entry) => normalizeModelRef(entry))
      .filter((entry): entry is string => Boolean(entry))
    : [];
  const timeoutMs = typeof raw.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs) && raw.timeoutMs > 0
    ? Math.floor(raw.timeoutMs)
    : null;

  return { primary, fallbacks: [...new Set(fallbacks)], timeoutMs };
}

/** 构造图片生成模型配置写入值 */
function buildImageGenerationModelConfigWrite(
  config: ImageGenerationModelConfig,
  existing: unknown,
): AgentModelConfigShape | undefined {
  const next: AgentModelConfigShape = isRecord(existing) ? { ...existing } : {};
  delete next.primary;
  delete next.fallbacks;
  delete next.timeoutMs;
  if (config.primary) next.primary = config.primary;
  if (config.fallbacks.length > 0) next.fallbacks = config.fallbacks;
  if (config.timeoutMs !== null) next.timeoutMs = config.timeoutMs;
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 从模型引用解析 provider */
function parseProviderFromModelRef(modelRef: string): string | null {
  const trimmed = modelRef.trim();
  const slash = trimmed.indexOf('/');
  if (slash <= 0 || slash >= trimmed.length - 1) {
    return null;
  }
  return trimmed.slice(0, slash).trim().toLowerCase();
}

/** 判断图片模型引用是否合法 */
function isValidImageModelRef(modelRef: string): boolean {
  return parseProviderFromModelRef(modelRef) !== null;
}

/** 从 provider entry 中提取模型 ID */
function extractModelIdFromProviderEntry(provider: unknown): string | null {
  if (!isRecord(provider)) return null;
  const models = provider.models;
  if (!Array.isArray(models)) return null;

  for (const model of models) {
    if (typeof model === 'string' && model.trim()) return model.trim();
    if (isRecord(model) && typeof model.id === 'string' && model.id.trim()) {
      return model.id.trim();
    }
  }
  return null;
}

/** 解析 OpenAI 图片 relay 模型 ID */
function resolveOpenAiImageRelayModelId(
  config: ImageGenerationModelConfig,
  openclawConfig: Record<string, unknown>,
): string {
  const primary = config.primary?.trim();
  if (primary) {
    const slash = primary.indexOf('/');
    if (slash > 0 && slash < primary.length - 1) {
      const provider = primary.slice(0, slash).toLowerCase();
      if (provider === CLAWX_OPENAI_IMAGE_PROVIDER_KEY || provider === 'openai') {
        return primary.slice(slash + 1).trim() || CLAWX_OPENAI_IMAGE_DEFAULT_MODEL;
      }
    }
  }

  const models = isRecord(openclawConfig.models) ? openclawConfig.models : null;
  const providers = models && isRecord(models.providers) ? models.providers : null;
  const providerEntry = providers ? providers[CLAWX_OPENAI_IMAGE_PROVIDER_KEY] : null;
  return extractModelIdFromProviderEntry(providerEntry) ?? CLAWX_OPENAI_IMAGE_DEFAULT_MODEL;
}

/** 读取图片生成模型配置 */
async function readImageGenerationConfig(): Promise<ImageGenerationModelConfig> {
  const config = await readOpenClawConfig();
  const agents = isRecord(config.agents) ? config.agents : null;
  const defaults = agents && isRecord(agents.defaults) ? agents.defaults : null;
  return parseImageGenerationModelConfig(defaults?.imageGenerationModel);
}

/** 保存图片生成模型配置 */
async function setImageGenerationConfig(
  next: ImageGenerationModelConfig,
): Promise<ImageGenerationModelConfig> {
  if (next.primary && !isValidImageModelRef(next.primary)) {
    throw new Error('图片生成主模型必须为 provider/model 格式');
  }
  for (const fallback of next.fallbacks) {
    if (!isValidImageModelRef(fallback)) {
      throw new Error(`图片生成备用模型格式无效：${fallback}`);
    }
  }

  let savedConfig: ImageGenerationModelConfig | undefined;
  await mutateOpenClawConfig((config) => {
    const agents = isRecord(config.agents) ? { ...config.agents } : {};
    const defaults = isRecord(agents.defaults) ? { ...agents.defaults } : {};
    const writeValue = buildImageGenerationModelConfigWrite({
      primary: next.primary,
      fallbacks: [...new Set(next.fallbacks.map((ref) => ref.trim()).filter(Boolean))],
      timeoutMs: next.timeoutMs,
    }, defaults.imageGenerationModel);

    if (writeValue) {
      defaults.imageGenerationModel = writeValue;
    } else {
      delete defaults.imageGenerationModel;
    }
    defaults.mediaGenerationAutoProviderFallback = false;
    agents.defaults = defaults;
    config.agents = agents;
    savedConfig = parseImageGenerationModelConfig(defaults.imageGenerationModel);
  });

  return savedConfig!;
}

/** 获取图片生成设置快照 */
export async function getImageGenerationSettingsSnapshot(): Promise<ImageGenerationSettingsSnapshot> {
  const openclawConfig = await readOpenClawConfig();
  const agents = isRecord(openclawConfig.agents) ? openclawConfig.agents : null;
  const defaults = agents && isRecord(agents.defaults) ? agents.defaults : null;
  const config = parseImageGenerationModelConfig(defaults?.imageGenerationModel);
  const snapshot = await listAgentsSnapshotFromConfig(openclawConfig as Record<string, unknown>);
  const autoProviderFallback = defaults?.mediaGenerationAutoProviderFallback !== false;
  const relayState = readOpenAiCompatibleImageRelayState(openclawConfig as Record<string, unknown>);
  const relayAuthProvider = relayState.providerKey === 'openai' ? 'openai' : CLAWX_OPENAI_IMAGE_PROVIDER_KEY;
  const apiKeyConfigured = Boolean(await getProviderApiKeyFromOpenClaw(relayAuthProvider));

  return {
    config,
    autoProviderFallback,
    defaultAgentId: snapshot.defaultAgentId,
    openAiRelay: {
      enabled: relayState.enabled,
      baseUrl: relayState.baseUrl,
      model: resolveOpenAiImageRelayModelId(config, openclawConfig as Record<string, unknown>),
      providerKey: relayState.providerKey,
      apiKeyConfigured,
    },
  };
}

/** 应用 OpenAI 兼容图片 relay 设置 */
export async function applyOpenAiImageRelaySettings(params: {
  enabled: boolean;
  baseUrl?: string | null;
  apiKey?: string;
  model?: string | null;
}): Promise<ImageGenerationSettingsSnapshot> {
  if (params.enabled) {
    const plugin = await ensureClawXOpenAiImagePluginInstalled();
    if (!plugin.installed) {
      throw new Error(plugin.warning || '图片生成插件安装失败');
    }
  }

  const currentConfig = await readImageGenerationConfig();
  const explicitModel = params.model?.trim();
  const modelId = explicitModel
    ? explicitModel.includes('/')
      ? explicitModel.slice(explicitModel.indexOf('/') + 1).trim()
      : explicitModel
    : currentConfig.primary?.startsWith(`${CLAWX_OPENAI_IMAGE_PROVIDER_KEY}/`)
      ? currentConfig.primary.slice(CLAWX_OPENAI_IMAGE_PROVIDER_KEY.length + 1).trim()
      : CLAWX_OPENAI_IMAGE_DEFAULT_MODEL;

  await syncOpenAiCompatibleImageRelay({
    enabled: params.enabled,
    baseUrl: params.enabled ? (params.baseUrl ?? '') : null,
    apiKey: params.apiKey,
    imageModelIds: [modelId || CLAWX_OPENAI_IMAGE_DEFAULT_MODEL],
  });

  if (params.enabled && (explicitModel || !currentConfig.primary)) {
    await setImageGenerationConfig({
      primary: `${CLAWX_OPENAI_IMAGE_PROVIDER_KEY}/${modelId || CLAWX_OPENAI_IMAGE_DEFAULT_MODEL}`,
      fallbacks: [],
      timeoutMs: null,
    });
  }

  return getImageGenerationSettingsSnapshot();
}

/** 检查图片生成运行配置状态 */
export async function checkImageGenerationStatus(): Promise<ImageGenerationStatusResult> {
  const snapshot = await getImageGenerationSettingsSnapshot();
  const installResult = await ensureClawXOpenAiImagePluginInstalled();

  if (!installResult.installed) {
    return { available: false, reason: installResult.warning || '图片生成插件未安装或未打包' };
  }
  if (!snapshot.openAiRelay.enabled) {
    return { available: false, reason: '图片生成未启用' };
  }
  if (!snapshot.openAiRelay.apiKeyConfigured) {
    return { available: false, reason: '图片生成 API Key 未配置' };
  }

  return { available: true, pluginVersion: '0.1.3' };
}

/** 判断图片 provider 是否已认证 */
async function isImageProviderAuthenticated(providerId: string): Promise<boolean> {
  if (providerId === CLAWX_OPENAI_IMAGE_PROVIDER_KEY) {
    return Boolean(await getProviderApiKeyFromOpenClaw(CLAWX_OPENAI_IMAGE_PROVIDER_KEY));
  }
  return Boolean(await getProviderApiKeyFromOpenClaw(providerId));
}

/** 查找图片生成测试 Agent */
function resolveImageGenerationTestAgent(
  agents: AgentSummary[],
  agentId: string,
): AgentSummary {
  const agent = agents.find((entry) => entry.id === agentId);
  if (!agent) throw new Error(`Agent "${agentId}" not found`);
  return agent;
}

/** 解析图片生成测试 Agent 目录 */
function resolveAgentDirForImageGenerationTest(agent: AgentSummary): string {
  return expandPath(agent.agentDir || `~/.openclaw/agents/${agent.id}/agent`);
}

/** 列出图片生成运行时 provider */
export async function listImageGenerationProvidersFromRuntime(): Promise<ImageGenerationProviderRow[]> {
  const openclawConfig = await readOpenClawConfig();
  const config = await readImageGenerationConfig();
  const selectedProviderId = config.primary ? parseProviderFromModelRef(config.primary) : null;
  const rows = await listImageGenerationProvidersInProcess({
    config: openclawConfig as Record<string, unknown>,
    selectedProviderId,
    isProviderConfigured: isImageProviderAuthenticated,
  });
  return rows;
}

/** 执行图片生成测试 */
export async function runImageGenerationTest(params: {
  agentId?: string;
  prompt?: string;
  model?: string;
}): Promise<ImageGenerationTestResult> {
  const snapshot = await listAgentsSnapshot();
  const agentId = params.agentId?.trim() || snapshot.defaultAgentId;
  const agent = resolveImageGenerationTestAgent(snapshot.agents, agentId);
  const config = await readImageGenerationConfig();
  const model = params.model?.trim() || config.primary || `${CLAWX_OPENAI_IMAGE_PROVIDER_KEY}/${CLAWX_OPENAI_IMAGE_DEFAULT_MODEL}`;
  const providerKey = parseProviderFromModelRef(model);

  if (!providerKey) {
    throw new Error('图片生成模型必须为 provider/model 格式');
  }
  if (!(await isImageProviderAuthenticated(providerKey))) {
    throw new Error(`Agent "${agent.name}" 未配置图片生成 provider "${providerKey}" 的 API Key`);
  }

  const prompt = params.prompt?.trim() || DEFAULT_TEST_PROMPT;
  const timeoutMs = Math.min(config.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS, IMAGE_GEN_UI_TEST_MAX_TIMEOUT_MS);
  const startedAt = Date.now();
  const command = `runtime:generateImage model=${model} agentDir=${resolveAgentDirForImageGenerationTest(agent)}`;

  try {
    const openclawConfig = await readOpenClawConfig();
    const result = await generateImageInProcess({
      config: openclawConfig as Record<string, unknown>,
      agentDir: resolveAgentDirForImageGenerationTest(agent),
      prompt,
      model,
      timeoutMs,
      size: DEFAULT_TEST_IMAGE_SIZE,
    });
    return {
      success: true,
      agentId,
      command,
      durationMs: Date.now() - startedAt,
      result,
    };
  } catch (error) {
    return {
      success: false,
      agentId,
      command,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
