// info 同步系统健康检查
// info 提供健康检查端点，返回存储状态、指标摘要、限流状态

import { MemorySyncStorage } from './storage';
import { syncMetrics } from './metrics';
import { syncRateLimiter } from './rateLimiter';

// info 健康检查结果
export interface SyncHealthCheckResult {
  // info 健康状态
  status: 'healthy' | 'degraded' | 'unhealthy';
  // info 检查时间
  timestamp: number;
  // info 运行时长（毫秒）
  uptime: number;
  // info 存储状态
  storage: {
    // info 存储是否可用
    available: boolean;
    // info 条目数量
    itemCount: number;
    // info 错误信息
    error?: string;
  };
  // info 指标摘要
  metrics: {
    // info 总操作数
    totalOperations: number;
    // info 成功率
    successRate: number;
    // info 平均延迟
    avgLatency: number;
  };
  // info 限流状态
  rateLimiter: {
    // info 限流器是否启用
    enabled: boolean;
    // info 各操作剩余令牌
    operations: Record<string, number>;
  };
  // info 各组件检查结果
  checks: {
    // info 存储检查
    storage: boolean;
    // info 指标采集器检查
    metrics: boolean;
    // info 限流器检查
    rateLimiter: boolean;
  };
}

// info 健康检查配置
interface HealthCheckConfig {
  // info 存储条目数告警阈值
  storageItemCountWarnThreshold: number;
  // info 成功率告警阈值
  successRateWarnThreshold: number;
}

// info 默认配置
const DEFAULT_CONFIG: HealthCheckConfig = {
  storageItemCountWarnThreshold: 10000,
  successRateWarnThreshold: 0.8,
};

// info 健康检查器
export class SyncHealthChecker {
  private config: HealthCheckConfig;

  constructor(config?: Partial<HealthCheckConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // info 执行健康检查
  async check(): Promise<SyncHealthCheckResult> {
    const checks = {
      storage: true,
      metrics: true,
      rateLimiter: true,
    };

    // info 检查存储
    let storageAvailable = true;
    let itemCount = 0;
    let storageError: string | undefined;

    try {
      // info 使用临时存储实例测试读写
      const testStorage = new MemorySyncStorage<{ test: boolean }>();
      await testStorage.create('health-check', { test: true });
      itemCount = await testStorage.count();
      await testStorage.delete('health-check');
    } catch (err) {
      storageAvailable = false;
      checks.storage = false;
      storageError = err instanceof Error ? err.message : String(err);
    }

    // info 检查指标采集器
    const metricsSnapshot = syncMetrics.getSnapshot();
    try {
      // info 验证指标采集器正常工作
      const testStart = syncMetrics.recordStart('health:test');
      void metricsSnapshot.summary.totalOperations; // info 验证可访问
      syncMetrics.recordSuccess('health:test', testStart);
    } catch {
      checks.metrics = false;
    }

    // info 检查限流器
    try {
      syncRateLimiter.register('health:check', { maxTokens: 1, refillRate: 1 });
      syncRateLimiter.tryAcquire('health:check');
    } catch {
      checks.rateLimiter = false;
    }

    // info 确定整体状态
    let status: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';
    if (!storageAvailable) {
      status = 'unhealthy';
    } else if (
      itemCount > this.config.storageItemCountWarnThreshold ||
      metricsSnapshot.summary.successRate < this.config.successRateWarnThreshold
    ) {
      status = 'degraded';
    }

    // info 收集限流状态
    const rateLimitOperations: Record<string, number> = {};
    const knownOps = [
      'draft:save', 'draft:load', 'quickPhrase:create',
      'quickPhrase:update', 'message:edit', 'message:fork',
      'health:check',
    ];
    for (const op of knownOps) {
      rateLimitOperations[op] = syncRateLimiter.getAvailableTokens(op);
    }

    return {
      status,
      timestamp: Date.now(),
      uptime: syncMetrics.getUptime(),
      storage: {
        available: storageAvailable,
        itemCount,
        error: storageError,
      },
      metrics: {
        totalOperations: metricsSnapshot.summary.totalOperations,
        successRate: metricsSnapshot.summary.successRate,
        avgLatency: metricsSnapshot.summary.avgLatency,
      },
      rateLimiter: {
        enabled: true,
        operations: rateLimitOperations,
      },
      checks,
    };
  }

  // info 快速健康检查（仅检查存储可用性）
  async quickCheck(): Promise<{ healthy: boolean; error?: string }> {
    try {
      const testStorage = new MemorySyncStorage<{ test: boolean }>();
      await testStorage.create('quick-check', { test: true });
      await testStorage.delete('quick-check');
      return { healthy: true };
    } catch (err) {
      return {
        healthy: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

// info 全局健康检查器单例
export const syncHealthChecker = new SyncHealthChecker();