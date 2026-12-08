// info 本地模型网关降级状态机：连续错误计数、冷却与手动恢复

import type {
  LocalModelGatewayFailoverConfig,
  LocalModelGatewayProviderRuntimeStatus,
} from '../../../../../shared/ide/localModelGateway';

// info 降级参数别名
export type LocalGatewayFailoverOptions = LocalModelGatewayFailoverConfig;

// info 触发降级后的结果
export interface LocalGatewayFailoverResult {
  // info 是否达到阈值并触发降级
  degraded: boolean;
  // info 冷却截止时间戳（0 表示未进入冷却）
  cooldownUntil: number;
}

// info 空供应商状态
function createEmptyState(): LocalModelGatewayProviderRuntimeStatus {
  return { consecutiveErrors: 0, cooldownUntil: 0 };
}

// info 单网关降级状态机
export class LocalGatewayFailoverState {
  // info 各供应商运行时状态
  private readonly states = new Map<
    string,
    LocalModelGatewayProviderRuntimeStatus
  >();
  // info 裸名模型锚点表（modelId → 锚定供应商 id）：锚点健康时粘住不走优先级，
  // info 锚点故障后按优先级重锚；锚点恢复不自动回切（迟滞，避免缓存抖动）
  private readonly anchors = new Map<string, string>();

  // info 构造并持有网关级降级参数
  constructor(private readonly config: LocalGatewayFailoverOptions) {}

  // info 读取单个供应商状态（缺省为空状态）
  getProviderState(providerId: string): LocalModelGatewayProviderRuntimeStatus {
    const state = this.states.get(providerId);
    return state ? { ...state } : createEmptyState();
  }

  // info 判断供应商是否处于冷却中
  isCoolingDown(providerId: string, now: number = Date.now()): boolean {
    const state = this.states.get(providerId);
    return !!state && state.cooldownUntil > now;
  }

  // info 读取裸名模型当前锚定的供应商 id（无锚点返回 null）
  getAnchor(modelId: string): string | null {
    return this.anchors.get(modelId) ?? null;
  }

  // info 设置/重置裸名模型锚点（路由选定供应商后调用）
  setAnchor(modelId: string, providerId: string): void {
    this.anchors.set(modelId, providerId);
  }

  // info 清除指向指定供应商的全部锚点（该供应商进入冷却/手动重置时调用，
  // info 下次路由按优先级重新锚定）
  clearAnchorsForProvider(providerId: string): void {
    for (const [modelId, anchored] of this.anchors) {
      if (anchored === providerId) this.anchors.delete(modelId);
    }
  }

  // info 记录一次成功：清零连续错误与冷却（锚点不变——迟滞回切）
  recordSuccess(providerId: string): void {
    this.states.delete(providerId);
  }

  // info 记录一次上游失败：达到阈值时触发降级
  recordFailure(
    providerId: string,
    now: number = Date.now(),
  ): LocalGatewayFailoverResult {
    const current = this.states.get(providerId) ?? createEmptyState();
    const consecutiveErrors = current.consecutiveErrors + 1;
    // info 未达到阈值：仅累加计数
    if (consecutiveErrors < this.config.errorThreshold) {
      this.states.set(providerId, { ...current, consecutiveErrors });
      return { degraded: false, cooldownUntil: current.cooldownUntil };
    }
    // info 达到阈值：按开关决定是否冷却，并清零计数等待探测
    const cooldownUntil = this.config.disableProviderOnFailover
      ? now + this.config.cooldownMs
      : 0;
    this.states.set(providerId, { consecutiveErrors: 0, cooldownUntil });
    return { degraded: true, cooldownUntil };
  }

  // info 手动恢复供应商：清零连续错误并解除冷却
  reset(providerId: string): void {
    this.states.delete(providerId);
  }

  // info 导出状态快照（过期冷却归一化为 0）+ 锚点表
  snapshot(
    now: number = Date.now(),
  ): Record<string, LocalModelGatewayProviderRuntimeStatus> {
    const result: Record<string, LocalModelGatewayProviderRuntimeStatus> = {};
    for (const [providerId, state] of this.states) {
      result[providerId] = {
        consecutiveErrors: state.consecutiveErrors,
        cooldownUntil: state.cooldownUntil > now ? state.cooldownUntil : 0,
      };
    }
    return result;
  }

  // info 导出锚点表快照（modelId → providerId，供运行时状态透出）
  snapshotAnchors(): Record<string, string> {
    return Object.fromEntries(this.anchors);
  }
}
