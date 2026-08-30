import {
  clampModelContextWindow,
  type ModelCapabilityContext,
} from '../shared/providers/model-capabilities';

export const COMPACTION_RESERVE_TOKENS_FLOOR_RATIO = 0.25;
export const DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR = 50_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// 从配置中解析指定模型的显式上下文窗口；无显式元数据时返回 undefined，
// 刻意不做模型名推断——推断结果与 OpenClaw 自身 fallback 可能不一致，导致预算失真
export function resolveModelContextWindow(
  config: Record<string, unknown>,
  modelRef: string | null | undefined,
): number | undefined {
  const normalizedModelRef = modelRef?.trim();
  if (!normalizedModelRef) return undefined;
  const separatorIndex = normalizedModelRef.indexOf('/');
  if (separatorIndex <= 0 || separatorIndex === normalizedModelRef.length - 1) return undefined;

  const providerKey = normalizedModelRef.slice(0, separatorIndex);
  const modelId = normalizedModelRef.slice(separatorIndex + 1);
  const models = isRecord(config.models) ? config.models : undefined;
  const providers = models && isRecord(models.providers) ? models.providers : undefined;
  const provider = providers && isRecord(providers[providerKey]) ? providers[providerKey] : undefined;
  const rows = provider && Array.isArray(provider.models) ? provider.models : [];
  const row = rows.find((candidate) => isRecord(candidate) && candidate.id === modelId);
  const context: ModelCapabilityContext = {
    providerKey,
    apiProtocol: typeof provider?.api === 'string' ? provider.api : undefined,
  };
  const configuredContextTokens = row?.contextTokens;
  const configuredNativeWindow = row?.contextWindow;
  const configuredContextWindow = (
    typeof configuredContextTokens === 'number'
    && Number.isFinite(configuredContextTokens)
    && configuredContextTokens > 0
  )
    ? configuredContextTokens
    : configuredNativeWindow;
  if (typeof configuredContextWindow === 'number' && Number.isFinite(configuredContextWindow) && configuredContextWindow > 0) {
    return clampModelContextWindow(configuredContextWindow, context);
  }

  return undefined;
}

/**
 * 按显式配置的上下文窗口预留 25%；模型无显式元数据时退回保守的 50k
 * 而非根据模型名猜测窗口。写盘前在 mutator 中调用。
 */
export function applyModelAwareCompactionReserveTokensFloor(
  config: Record<string, unknown>,
  modelRef: string | null | undefined,
): boolean {
  const contextWindow = resolveModelContextWindow(config, modelRef);
  const reserveTokensFloor = contextWindow === undefined
    ? DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR
    : Math.floor(contextWindow * COMPACTION_RESERVE_TOKENS_FLOOR_RATIO);
  const agents = isRecord(config.agents) ? config.agents : {};
  const defaults = isRecord(agents.defaults) ? agents.defaults : {};
  const compaction = isRecord(defaults.compaction) ? defaults.compaction : {};
  if (compaction.reserveTokensFloor === reserveTokensFloor) return false;

  compaction.reserveTokensFloor = reserveTokensFloor;
  defaults.compaction = compaction;
  agents.defaults = defaults;
  config.agents = agents;
  return true;
}
