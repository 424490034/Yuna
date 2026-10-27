// info ApiKeyRotator — 多 API Key 轮转
// info 当某个 Key 触发 429/配额超限时，自动切换到下一个可用 Key
// info 所有 Key 都失败时清空失败标记循环复用（避免永久卡死）
// info L6: 配合 retryAsync 使用，streamChat 每次重试时读取当前 Key

import { aiLogger } from '../../logger';
// info 池相关日志脱敏（key 仅保留尾 4 位）
import { maskKeyTail } from './keyPrivacy';

// info Key 健康状态
interface KeyState {
  // info Key 字符串
  key: string;
  // info 连续失败次数
  failureCount: number;
  // info 上次失败时间戳
  lastFailedAt: number;
}

// info 轮转策略配置
export interface ApiKeyRotatorConfig {
  // info 单个 Key 连续失败多少次后视为"故障"，触发切换（默认 1）
  failureThreshold?: number;
  // info Key 冷却时间（ms），故障 Key 在此期间不被选中（默认 60s）
  cooldownMs?: number;
  // info 健康窗口：连续成功 N 次后清空所有 Key 的失败计数（默认 10）
  healthSuccessThreshold?: number;
}

// info 默认配置
const DEFAULT_CONFIG: Required<ApiKeyRotatorConfig> = {
  failureThreshold: 1,
  cooldownMs: 60_000,
  healthSuccessThreshold: 10,
};

export class ApiKeyRotator {
  // info Key 状态列表（按初始顺序）
  private readonly states: KeyState[];
  // info 当前 Key 索引
  private currentIndex = 0;
  // info 配置
  private readonly config: Required<ApiKeyRotatorConfig>;
  // info 连续成功计数（健康窗口判定）
  private consecutiveSuccesses = 0;

  constructor(keys: string[], config?: ApiKeyRotatorConfig) {
    // info 去重 + 去空
    const unique = Array.from(new Set(keys.map((k) => k.trim()).filter((k) => k.length > 0)));
    if (unique.length === 0) {
      throw new Error('[ApiKeyRotator] 至少需要一个非空 API Key');
    }

    this.states = unique.map((key) => ({
      key,
      failureCount: 0,
      lastFailedAt: 0,
    }));
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // info 获取当前 Key（调用方每次请求时读取，确保拿到最新）
  getCurrentKey(): string {
    return this.states[this.currentIndex].key;
  }

  // info 获取当前 Key 索引（监控/调试用）
  getCurrentIndex(): number {
    return this.currentIndex;
  }

  // info 标记当前 Key 成功（健康窗口判定）
  markSuccess(): void {
    this.consecutiveSuccesses++;
    // info L9 风格的健康窗口：连续成功后清空所有 Key 的失败计数
    if (this.consecutiveSuccesses >= this.config.healthSuccessThreshold) {
      for (const state of this.states) {
        state.failureCount = 0;
        state.lastFailedAt = 0;
      }
      this.consecutiveSuccesses = 0;
      aiLogger.info(
        `[ApiKeyRotator] 健康窗口触发：清空所有 Key 失败计数（共 ${this.states.length} 个 Key）`,
      );
    }
  }

  // info 标记某个 Key 失败 — 达到阈值时自动切换到下一个可用 Key
  // info 返回 true 表示已切换到新 Key，false 表示未切换
  // info B-P1-1: actualKey 指定本次请求实际使用的 Key 值，
  // info 避免并发请求间失败被记到已轮转后的 Key 上（此前按 currentIndex 定位会错记健康 Key）
  markFailureAndRotate(actualKey?: string): boolean {
    this.consecutiveSuccesses = 0;
    const targetIndex = actualKey
      ? this.states.findIndex((s) => s.key === actualKey)
      : -1;
    const target = targetIndex >= 0 ? targetIndex : this.currentIndex;
    const current = this.states[target];
    current.failureCount++;
    current.lastFailedAt = Date.now();

    // info 未达阈值：不切换
    if (current.failureCount < this.config.failureThreshold) {
      return false;
    }

    // info 失败的是非当前 Key（并发场景下其他请求已轮转）— 不切换，避免打乱当前选择
    if (target !== this.currentIndex) {
      return false;
    }

    // info 找下一个可用 Key
    const nextIndex = this.findNextAvailableIndex();
    if (nextIndex === -1) {
      // info P2: 所有 Key 均故障或冷却中 — 不清零失败标记（保留冷却语义），
      // info 轮转到下一个 Key，由 retryAsync 的退避延迟提供天然冷却时间，
      // info 避免之前"清零全部失败计数"导致同一刚失败 Key 被反复命中
      aiLogger.warn(
        `[ApiKeyRotator] 所有 ${this.states.length} 个 Key 均故障或冷却中，轮转继续尝试`,
      );
      this.currentIndex = (this.currentIndex + 1) % this.states.length;
      return true;
    }

    if (nextIndex === this.currentIndex) {
      return false;
    }

    aiLogger.info(
      `[ApiKeyRotator] Key 切换：#${this.currentIndex} → #${nextIndex}`,
    );
    this.currentIndex = nextIndex;
    return true;
  }

  // info 查找下一个可用的 Key 索引
  // info "可用" = 失败次数未超阈值 OR 已过冷却期
  private findNextAvailableIndex(): number {
    const now = Date.now();
    for (let i = 1; i <= this.states.length; i++) {
      const idx = (this.currentIndex + i) % this.states.length;
      const state = this.states[idx];
      // info 冷却期已过 → 视为可用并重置失败计数
      if (
        state.failureCount >= this.config.failureThreshold &&
        now - state.lastFailedAt >= this.config.cooldownMs
      ) {
        state.failureCount = 0;
        return idx;
      }
      // info 未达失败阈值 → 可用
      if (state.failureCount < this.config.failureThreshold) {
        return idx;
      }
    }
    return -1;
  }

  // info 获取 Key 总数
  getTotalCount(): number {
    return this.states.length;
  }

  // info B2: 获取当前 Key 列表（原值顺序）— 供进程级缓存校验 Key 是否变更
  getKeys(): string[] {
    return this.states.map((s) => s.key);
  }

  // info 获取当前可用 Key 数量（未故障或在冷却期的）
  getAvailableCount(): number {
    const now = Date.now();
    return this.states.filter((s) => {
      if (s.failureCount < this.config.failureThreshold) return true;
      return now - s.lastFailedAt >= this.config.cooldownMs;
    }).length;
  }

  // info 调试用：获取所有 Key 状态（脱敏，仅尾 4 位）
  debugState(): Array<{ index: number; keyTail: string; failures: number; lastFailedAgoMs: number }> {
    const now = Date.now();
    return this.states.map((s, i) => ({
      index: i,
      keyTail: maskKeyTail(s.key),
      failures: s.failureCount,
      lastFailedAgoMs: s.lastFailedAt > 0 ? now - s.lastFailedAt : 0,
    }));
  }
}

// info 检测错误是否表示 API Key 配额/限流问题（触发轮转）
export function isApiKeyQuotaError(err: unknown): boolean {
  if (!err) return false;

  // info 状态码 429（Too Many Requests）或 401（Invalid API Key）
  const status =
    (err as { status?: number; statusCode?: number }).status ??
    (err as { statusCode?: number }).statusCode;
  if (status === 429 || status === 401) return true;

  // info 错误代码或消息匹配限流/配额关键词
  const message = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string }).code ?? '';
  const patterns = [
    /rate.?limit/i,
    /quota/i,
    /insufficient.*quota/i,
    /too.?many.?requests/i,
    /api.?key.*invalid/i,
    /api.?key.*exceeded/i,
    /billing/i,
  ];
  return patterns.some((p) => p.test(message) || p.test(code));
}
