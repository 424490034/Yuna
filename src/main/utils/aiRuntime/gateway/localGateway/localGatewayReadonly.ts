// info 编码 CLI 本地 API 网关只读视图构造：从工具配置映射为只读条目

import type { LocalModelGatewayReadonlyView } from '../../../../../shared/ide/localModelGateway';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  readCliGatewaySource,
  type CodeCli,
  type CodeCliToolState,
} from '../../../../../shared/types/codeCli';
import type { ConfiguredGatewayRuntime } from './localGatewayConfiguredRuntime';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../shared/data/presets/codeCliTools';

// info 只读映射入参
export interface LocalGatewayReadonlySource {
  // info 工具状态表
  states: Record<string, CodeCliToolState>;
  // info 全局网关地址
  baseUrl: string;
  // info 全局网关 Key
  apiKey: string;
  // info 全局网关是否运行
  running: boolean;
  // info 解析供应商展示名
  resolveProviderLabel: (providerId: string) => Promise<string>;
  // info 解析已配置网关（返回 null 时跳过该条目）
  resolveConfiguredGateway?: (
    gatewayId: string,
    modelId: string,
  ) => ConfiguredGatewayRuntime | null;
}

// info 读取网关记录中的底层供应商 id
function readGatewayProviderId(
  config: Record<string, unknown> | undefined,
): string | null {
  const value = config?.gatewayProviderId;
  return typeof value === 'string' && value ? value : null;
}

// info 剥离模型目录 id 的供应商前缀
function stripProviderPrefix(modelId: string, providerId: string): string {
  const prefix = `${providerId}/`;
  return modelId.startsWith(prefix) ? modelId.slice(prefix.length) : modelId;
}

// info 构造每个工具的本地 API 网关只读条目（每工具最多一条）
export async function buildLocalGatewayReadonlyViews(
  source: LocalGatewayReadonlySource,
): Promise<LocalModelGatewayReadonlyView[]> {
  // info 供应商展示名缓存（避免重复解析同一供应商）
  const labelCache = new Map<string, string>();
  const entries: LocalModelGatewayReadonlyView[] = [];
  for (const [toolId, state] of Object.entries(source.states)) {
    if (!state || state.current !== CLI_API_GATEWAY_PROVIDER_ID) continue;
    const providerConfig = state.providers?.[CLI_API_GATEWAY_PROVIDER_ID];
    const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
    // info 已配置网关：按网关 id + 裸模型名解析连接信息
    if (readCliGatewaySource(providerConfig?.config) === 'configured') {
      const gatewayId =
        typeof providerConfig?.config?.gatewayId === 'string'
          ? providerConfig.config.gatewayId
          : null;
      const gatewayModelId =
        typeof providerConfig?.config?.gatewayModelId === 'string'
          ? providerConfig.config.gatewayModelId
          : null;
      if (!gatewayId || !gatewayModelId || !source.resolveConfiguredGateway) {
        continue;
      }
      const resolved = source.resolveConfiguredGateway(gatewayId, gatewayModelId);
      if (!resolved) continue;
      entries.push({
        id: `codecli:${toolId}`,
        toolId,
        toolLabel: preset?.name ?? toolId,
        providerId: resolved.providerId,
        providerLabel: resolved.providerLabel || resolved.gatewayName,
        modelId: resolved.modelId,
        modelLabel: resolved.modelLabel,
        baseUrl: resolved.baseUrl,
        apiKey: resolved.apiKey,
        running: resolved.running,
      });
      continue;
    }
    const providerId = readGatewayProviderId(providerConfig?.config);
    const rawModelId = providerConfig?.modelId;
    if (!providerId || !rawModelId) continue;

    let providerLabel = labelCache.get(providerId);
    if (!providerLabel) {
      providerLabel = await source.resolveProviderLabel(providerId);
      labelCache.set(providerId, providerLabel);
    }
    const modelId = stripProviderPrefix(rawModelId, providerId);
    entries.push({
      id: `codecli:${toolId}`,
      toolId,
      toolLabel: preset?.name ?? toolId,
      providerId,
      providerLabel,
      modelId,
      modelLabel: modelId,
      baseUrl: source.baseUrl,
      apiKey: source.apiKey,
      running: source.running,
    });
  }
  return entries.sort((left, right) =>
    left.toolLabel.localeCompare(right.toolLabel),
  );
}
