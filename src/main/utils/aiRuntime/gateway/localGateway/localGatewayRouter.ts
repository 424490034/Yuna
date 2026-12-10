// info 本地模型网关多供应商路由：裸名锚定粘性 + 优先级降级 + 地址锁定
// info 三层语义：地址形态（providerId:modelId）锁定显式供应商不降级；
// info 裸名锚定粘性（锚点健康优先走，故障后按优先级重锚，锚点恢复不回切——迟滞防缓存抖动）；
// info 锚定/降级的候选顺序均沿用供应商优先级

import {
  normalizeLocalModelGatewayRequestedModel,
  parseLocalGatewayModelAddress,
  sortLocalModelGatewayProvidersForModel,
  type LocalModelGatewayProviderBinding,
} from '../../../../../shared/ide/localModelGateway';
import type { LocalGatewayFailoverState } from './localGatewayFailover';

// info 路由结果
export type FailoverRouteOutcome =
  | { kind: 'response'; response: Response }
  | { kind: 'model_not_allowed' }
  | { kind: 'unavailable' };

// info 路由入参
export interface FailoverRouteOptions {
  // info 网关供应商绑定
  providers: readonly LocalModelGatewayProviderBinding[];
  // info 降级状态机（含锚点表）
  failoverState: LocalGatewayFailoverState;
  // info 调用指定供应商的上游
  invoke: (providerId: string, modelId: string) => Promise<Response>;
  // info 判断响应是否计入连续错误
  isFailoverResponse: (response: Response) => boolean;
}

// info 确定本次请求的候选顺序（返回 null 表示模型不在允许列表）
// info 地址形态：锁定单一供应商；裸名：锚点优先（健康时仅锚点一家），否则按优先级全序
function resolveCandidates(
  options: FailoverRouteOptions,
  lockedProvider: LocalModelGatewayProviderBinding | undefined,
  bareModelId: string,
): LocalModelGatewayProviderBinding[] | null {
  if (lockedProvider) return [lockedProvider];
  const ordered = sortLocalModelGatewayProvidersForModel(
    options.providers,
    bareModelId,
  );
  if (ordered.length === 0) return null;
  // info 裸名锚定粘性：锚点存在且在候选列表内且未冷却 → 仅锚点一家（迟滞不回切的基础）
  const anchorId = options.failoverState.getAnchor(bareModelId);
  if (anchorId) {
    const anchored = ordered.find((provider) => provider.providerId === anchorId);
    if (anchored && !options.failoverState.isCoolingDown(anchorId)) {
      return [anchored];
    }
    // info 锚点失效（被清/不在列表/冷却中）：清除旧锚，按优先级重新挑选
    options.failoverState.clearAnchorsForProvider(anchorId);
  }
  return ordered;
}

// info 按模型名路由：地址锁定 → 裸名锚定粘性 → 优先级降级
export async function routeWithFailover(
  requestedModel: string,
  options: FailoverRouteOptions,
): Promise<FailoverRouteOutcome> {
  // info 剥离 Gemini 哨兵后匹配允许模型
  const modelId = normalizeLocalModelGatewayRequestedModel(requestedModel);
  // info 地址形态拆出锁定供应商（providerId:modelId）；裸名 lockedProviderId 为 null
  const address = parseLocalGatewayModelAddress(modelId);
  const lockedProviderId = address?.providerId ?? null;
  const bareModelId = address?.modelId ?? modelId;
  // info 地址锁定：组合（供应商 + 模型）不在网关允许列表时报 model_not_allowed（地址型 id 只由 /v1/models 生成，
  // info 拿不到组合说明客户端缓存过期），命中时候选退化为单一供应商
  const lockedProvider = lockedProviderId
    ? options.providers.find(
        (provider) =>
          provider.providerId === lockedProviderId &&
          provider.models.some((model) => model.modelId === bareModelId),
      )
    : undefined;
  if (lockedProviderId && !lockedProvider) return { kind: 'model_not_allowed' };

  // info 锚定降级扩展：锚点单候选降级后同请求内回退全序候选重锚（sticky→fallback 单次往返）
  let candidates = resolveCandidates(options, lockedProvider, bareModelId);
  // info 不在允许列表：由调用方返回 4xx
  if (!candidates) return { kind: 'model_not_allowed' };
  // info 是否处于锚定单候选模式（降级后需扩展候选重试）
  const wasAnchoredSticky =
    !lockedProviderId &&
    candidates.length === 1 &&
    options.failoverState.getAnchor(bareModelId) === candidates[0].providerId;
  // info 已尝试降级的供应商（锚定扩展后防重复 invoke）
  const degradedProviderIds = new Set<string>();

  let index = 0;
  while (index < candidates.length) {
    const provider = candidates[index];
    index += 1;
    // info 已在本次请求中降级过的供应商不再重试
    if (degradedProviderIds.has(provider.providerId)) continue;
    // info 冷却中的供应商直接跳过（锚点失效时已在候选解析阶段重锚）
    if (options.failoverState.isCoolingDown(provider.providerId)) continue;
    const response = await options.invoke(provider.providerId, bareModelId);
    // info 成功：清零连续错误，并锚定裸名流量到本次供应商（锚点健康即粘住，不回切）
    if (response.ok) {
      options.failoverState.recordSuccess(provider.providerId);
      if (!lockedProviderId) {
        options.failoverState.setAnchor(bareModelId, provider.providerId);
      }
      return { kind: 'response', response };
    }
    // info 非降级类错误（4xx）：原样返回且不改变健康状态
    if (!options.isFailoverResponse(response)) {
      return { kind: 'response', response };
    }
    // info 计入连续错误；未达阈值直接返回本次错误（锚点不动——单次失败不迁移粘性）
    const failure = options.failoverState.recordFailure(provider.providerId);
    if (!failure.degraded) {
      return { kind: 'response', response };
    }
    // info 达到阈值降级：清除指向该供应商的锚点并记录，后续候选不再重试它
    degradedProviderIds.add(provider.providerId);
    if (!lockedProviderId) {
      options.failoverState.clearAnchorsForProvider(provider.providerId);
    }
    // info 锚定单候选降级：本次请求内扩展回全序候选（排除已降级者），继续跨供应商降级
    if (wasAnchoredSticky) {
      const expanded = sortLocalModelGatewayProvidersForModel(
        options.providers,
        bareModelId,
      );
      candidates = [...candidates, ...expanded];
    }
  }

  // info 无可用候选或全部降级失败（含地址锁定供应商不存在/冷却中）
  return { kind: 'unavailable' };
}
