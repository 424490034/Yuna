// info 编码 CLI 本地 API 网关只读视图构造：从工具配置映射为只读条目

import type { LocalModelGatewayReadonlyView } from '../../../../../shared/ide/localModelGateway';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  type CodeCli,
  type CodeCliToolState,
} from '../../../../../shared/types/codeCli';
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
    const providerId = readGatewayProviderId(providerConfig?.config);
    const rawModelId = providerConfig?.modelId;
    if (!providerId || !rawModelId) continue;

    let providerLabel = labelCache.get(providerId);
    if (!providerLabel) {
      providerLabel = await source.resolveProviderLabel(providerId);
      labelCache.set(providerId, providerLabel);
    }
    const modelId = stripProviderPrefix(rawModelId, providerId);
    const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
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
