// info 后端统一同步服务提供者
// info 整合所有同步端点处理器，提供统一的服务入口
// info 包括：初始化、指标暴露、健康检查、定期清理、服务注册

import { aiLogger } from '../../../../logger';
import { syncMetrics } from './metrics';
import { syncHealthChecker } from './health';
import { MemorySyncStorage } from './storage';
import { TransactionManager } from './transaction';

// info 同步服务配置
export interface SyncProviderConfig {
  // info 定期清理过期条目间隔（毫秒），默认 5 分钟
  cleanIntervalMs?: number;
  // info 指标聚合间隔（毫秒），默认 30 秒
  metricsIntervalMs?: number;
  // info 是否启用指标采集
  enableMetrics?: boolean;
  // info 是否启用审计日志
  enableAudit?: boolean;
}

// info 同步服务提供者
export class SyncProvider {
  // info 配置
  private config: Required<SyncProviderConfig>;
  // info 清理定时器
  private cleanTimer: ReturnType<typeof setInterval> | null = null;
  // info 指标定时器
  private metricsTimer: ReturnType<typeof setInterval> | null = null;
  // info 是否已初始化
  private initialized = false;
  // info 存储实例列表
  private storages: Set<MemorySyncStorage<unknown>> = new Set();

  // info 默认配置
  private static readonly DEFAULT_CONFIG: Required<SyncProviderConfig> = {
    cleanIntervalMs: 5 * 60 * 1000,
    metricsIntervalMs: 30 * 1000,
    enableMetrics: true,
    enableAudit: true,
  };

  constructor(config: SyncProviderConfig = {}) {
    this.config = { ...SyncProvider.DEFAULT_CONFIG, ...config };
  }

  // info 初始化同步服务
  async initialize(): Promise<void> {
    if (this.initialized) {
      aiLogger.warn('[SyncProvider] 已初始化，跳过重复初始化');
      return;
    }

    aiLogger.info('[SyncProvider] 初始化同步服务...');

    // info 启动定期清理
    if (this.config.cleanIntervalMs > 0) {
      this.startPeriodicCleanup();
    }

    // info 启动指标聚合
    if (this.config.enableMetrics) {
      this.startMetricsAggregation();
    }

    this.initialized = true;
    aiLogger.info('[SyncProvider] 同步服务初始化完成');
  }

  // info 注册存储实例
  registerStorage<T>(
    _name: string,
    storage: MemorySyncStorage<T>,
  ): void {
    this.storages.add(storage as MemorySyncStorage<unknown>);
    aiLogger.info(`[SyncProvider] 注册存储: ${_name}`);
  }

  // info 创建事务
  createTransaction<TContext = Record<string, unknown>>(): TransactionManager<TContext> {
    return new TransactionManager<TContext>();
  }

  // info 获取指标快照
  getMetrics() {
    return syncMetrics.getSnapshot();
  }

  // info 获取健康状态
  async getHealth() {
    return syncHealthChecker.check();
  }

  // info 启动定期清理
  private startPeriodicCleanup(): void {
    this.cleanTimer = setInterval(async () => {
      aiLogger.debug('[SyncProvider] 执行定期清理...');
      let totalCleaned = 0;

      for (const storage of this.storages) {
        const cleaned = await storage.cleanExpired();
        totalCleaned += cleaned;
      }

      if (totalCleaned > 0) {
        aiLogger.info(`[SyncProvider] 清理完成: 清理了 ${totalCleaned} 个过期条目`);
      }
    }, this.config.cleanIntervalMs);
  }

  // info 启动指标聚合
  private startMetricsAggregation(): void {
    this.metricsTimer = setInterval(() => {
      const snapshot = syncMetrics.getSnapshot();
      aiLogger.debug(
        `[SyncProvider] 指标: total=${snapshot.summary.totalOperations}, errors=${snapshot.summary.totalError}, avgLatency=${snapshot.summary.avgLatency}ms`,
      );
    }, this.config.metricsIntervalMs);
  }

  // info 销毁同步服务
  async destroy(): Promise<void> {
    aiLogger.info('[SyncProvider] 销毁同步服务...');

    if (this.cleanTimer) {
      clearInterval(this.cleanTimer);
      this.cleanTimer = null;
    }

    if (this.metricsTimer) {
      clearInterval(this.metricsTimer);
      this.metricsTimer = null;
    }

    this.storages.clear();
    this.initialized = false;

    aiLogger.info('[SyncProvider] 同步服务已销毁');
  }

  // info 是否已初始化
  get isInitialized(): boolean {
    return this.initialized;
  }
}

// info 全局同步服务提供者单例
let syncProviderInstance: SyncProvider | null = null;

// info 获取或创建同步服务提供者
export function getSyncProvider(config?: SyncProviderConfig): SyncProvider {
  if (!syncProviderInstance) {
    syncProviderInstance = new SyncProvider(config);
  }
  return syncProviderInstance;
}

// info 销毁全局同步服务提供者
export async function destroySyncProvider(): Promise<void> {
  if (syncProviderInstance) {
    await syncProviderInstance.destroy();
    syncProviderInstance = null;
  }
}