// info 本地模型网关多供应商路由：按优先级选择供应商并在连续错误时降级

import {
  normalizeLocalModelGatewayRequestedModel,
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
  // info 降级状态机
  failoverState: LocalGatewayFailoverState;
  // info 调用指定供应商的上游
  invoke: (providerId: string, modelId: string) => Promise<Response>;
  // info 判断响应是否计入连续错误
  isFailoverResponse: (response: Response) => boolean;
}

// info 按模型名与优先级路由，失败时降级到下一供应商
export async function routeWithFailover(
  requestedModel: string,
  options: FailoverRouteOptions,
): Promise<FailoverRouteOutcome> {
  // info 剥离 Gemini 哨兵后匹配允许模型
  const modelId = normalizeLocalModelGatewayRequestedModel(requestedModel);
  const candidates = sortLocalModelGatewayProvidersForModel(
    options.providers,
    modelId,
  );
  // info 不在允许列表：由调用方返回 4xx
  if (candidates.length === 0) return { kind: 'model_not_allowed' };

  for (const provider of candidates) {
    // info 冷却中的供应商直接跳过
    if (options.failoverState.isCoolingDown(provider.providerId)) continue;
    const response = await options.invoke(provider.providerId, modelId);
    // info 成功：清零连续错误
    if (response.ok) {
      options.failoverState.recordSuccess(provider.providerId);
      return { kind: 'response', response };
    }
    // info 非降级类错误（4xx）：原样返回且不改变健康状态
    if (!options.isFailoverResponse(response)) {
      return { kind: 'response', response };
    }
    // info 计入连续错误；未达阈值直接返回本次错误
    const failure = options.failoverState.recordFailure(provider.providerId);
    if (!failure.degraded) {
      return { kind: 'response', response };
    }
    // info 达到阈值：继续尝试下一优先级
  }

  // info 无可用候选或全部降级失败
  return { kind: 'unavailable' };
}
