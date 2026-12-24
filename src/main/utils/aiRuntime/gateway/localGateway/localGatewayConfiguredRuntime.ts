// info 已配置本地模型网关运行时解析：按网关 id + 模型名解析出可写入/启动的连接信息

import {
  LOCAL_MODEL_GATEWAY_LOOPBACK_HOST,
  buildLocalModelGatewayBaseUrl,
  mapGatewayProtocolToProviderProtocol,
  normalizeLocalModelGatewayRequestedModel,
  resolveLocalGatewayProviderBinding,
  type LocalModelGatewayProtocol,
  type LocalModelGatewayProviderProtocol,
} from '../../../../../shared/ide/localModelGateway';
import { localModelGatewayRegistry } from './LocalModelGatewayRegistry';
import { LOCAL_LLM_PROVIDER_ID } from '../../../../../shared/localLlm/contracts';

// 本地模型在网关模型列表与 CLI 选项中的 providerId 标识
const LOCAL_LLM_ROUTE_PROVIDER_ID = LOCAL_LLM_PROVIDER_ID;

// info 已配置网关解析结果
export interface ConfiguredGatewayRuntime {
  // info 网关 id
  gatewayId: string;
  // info 网关展示名
  gatewayName: string;
  // info 网关基地址（仅 host:port，由 CLI 自行拼接协议路径）
  baseUrl: string;
  // info 网关 API Key
  apiKey: string;
  // info 网关入站协议
  protocol: LocalModelGatewayProtocol;
  // info 网关入站协议映射后的底层协议（CLI builder 使用）
  providerProtocol: LocalModelGatewayProviderProtocol;
  // info 模型命中的供应商 id
  providerId: string;
  // info 模型命中的供应商展示名
  providerLabel: string;
  // info 裸模型 id
  modelId: string;
  // info 模型展示名
  modelLabel: string;
  // info 网关是否正在监听（只读展示用）
  running: boolean;
}

// info 解析选项
export interface ResolveConfiguredGatewayOptions {
  // info 是否要求网关正在运行（默认 true；只读展示传 false）
  requireRunning?: boolean;
  // info 锁定底层供应商 id（providerId:modelId 地址语义；锁定组合不存在时返回 null）
  lockedProviderId?: string | null;
}

// info 按网关 id 与模型名解析已配置网关（未运行/模型不允许时返回 null）
export function resolveConfiguredGatewayRuntime(
  gatewayId: string,
  modelId: string,
  options?: ResolveConfiguredGatewayOptions,
): ConfiguredGatewayRuntime | null {
  const id = gatewayId.trim();
  const requested = normalizeLocalModelGatewayRequestedModel(modelId);
  if (!id || !requested) return null;
  const gateway = localModelGatewayRegistry
    .list()
    .gateways.find((item) => item.id === id);
  if (!gateway) return null;
  if (options?.requireRunning !== false && !gateway.status.running) return null;
  // 本地模型显式路由：providerId 锁定为 local-llm 或模型地址带 local-llm: 前缀时直达本地模型适配器
  const bareLocalId = requested.startsWith(`${LOCAL_LLM_ROUTE_PROVIDER_ID}:`)
    ? requested.slice(LOCAL_LLM_ROUTE_PROVIDER_ID.length + 1)
    : requested;
  if (
    options?.lockedProviderId === LOCAL_LLM_ROUTE_PROVIDER_ID ||
    (!options?.lockedProviderId && requested.startsWith(`${LOCAL_LLM_ROUTE_PROVIDER_ID}:`))
  ) {
    const modelLabel = bareLocalId;
    return {
      gatewayId: gateway.id,
      gatewayName: gateway.name,
      baseUrl: buildLocalModelGatewayBaseUrl(
        LOCAL_MODEL_GATEWAY_LOOPBACK_HOST,
        gateway.port,
      ),
      apiKey: gateway.apiKey,
      protocol: gateway.protocol,
      providerProtocol: mapGatewayProtocolToProviderProtocol(gateway.protocol),
      providerId: LOCAL_LLM_ROUTE_PROVIDER_ID,
      providerLabel: '本地模型',
      modelId: `${LOCAL_LLM_ROUTE_PROVIDER_ID}:${bareLocalId}`,
      modelLabel,
      running: gateway.status.running,
    };
  }
  // info 有锁定供应商时精确匹配（组合不存在返回 null），无锁定沿用按优先级挑选首个候选
  const binding = resolveLocalGatewayProviderBinding(
    gateway.providers,
    requested,
    options?.lockedProviderId ?? null,
  );
  if (!binding) return null;
  const model = binding.models.find((item) => item.modelId === requested);
  return {
    gatewayId: gateway.id,
    gatewayName: gateway.name,
    baseUrl: buildLocalModelGatewayBaseUrl(
      LOCAL_MODEL_GATEWAY_LOOPBACK_HOST,
      gateway.port,
    ),
    apiKey: gateway.apiKey,
    protocol: gateway.protocol,
    providerProtocol: mapGatewayProtocolToProviderProtocol(gateway.protocol),
    providerId: binding.providerId,
    providerLabel: binding.providerLabel,
    modelId: requested,
    modelLabel: model?.modelLabel ?? requested,
    running: gateway.status.running,
  };
}
