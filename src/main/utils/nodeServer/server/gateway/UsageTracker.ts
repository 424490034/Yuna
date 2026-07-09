import { store } from '../../store/basicsModel';
import type { UsageEntry, UsageSummary, TimeRange } from './types';
import { StoreStorageKey } from '../../../../consts';

// info 用量存储 key
const USAGE_STORE_KEY = StoreStorageKey.GatewayUsageStore;

// info 用量记录存储结构
interface StoredUsageEntry extends UsageEntry {
  // info 记录 ID
  id: string;
}

// info 用量追踪器
class UsageTracker {
  // info 内存缓冲区
  private buffer: StoredUsageEntry[] = [];

  // info 持久化间隔（毫秒）
  private flushInterval: number = 60 * 1000;

  // info 上次刷新时间
  private lastFlush: number = Date.now();

  // info 记录一次请求的用量
  record(entry: UsageEntry): void {
    this.buffer.push({
      id: `${entry.keyId}-${entry.timestamp}-${Math.random().toString(36).slice(2, 8)}`,
      ...entry,
    });

    // info 缓冲区达到 100 条或超过 60 秒时刷新
    if (this.buffer.length >= 100 || Date.now() - this.lastFlush > this.flushInterval) {
      this.flush();
    }
  }

  // info 刷新缓冲区到持久化存储
  private flush(): void {
    if (this.buffer.length === 0) {
      return;
    }

    const existing = store.get<StoredUsageEntry[]>(USAGE_STORE_KEY) || [];
    const updated = [...existing, ...this.buffer];

    // info 只保留最近 30 天的数据
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const filtered = updated.filter((entry) => entry.timestamp > thirtyDaysAgo);

    // info 最多保留 10000 条
    const trimmed = filtered.slice(-10000);

    store.set(USAGE_STORE_KEY, trimmed);
    this.buffer = [];
    this.lastFlush = Date.now();
  }

  // info 查询某 API Key 的累计用量
  async queryByKey(keyId: string, range: TimeRange): Promise<UsageSummary> {
    this.flush();

    const stored = store.get<StoredUsageEntry[]>(USAGE_STORE_KEY) || [];
    const entries = stored.filter(
      (entry: StoredUsageEntry) =>
        entry.keyId === keyId &&
        entry.timestamp >= range.start &&
        entry.timestamp <= range.end,
    );

    return this.summarize(entries);
  }

  // info 查询某模型的累计用量
  async queryByModel(model: string, range: TimeRange): Promise<UsageSummary> {
    this.flush();

    const stored = store.get<StoredUsageEntry[]>(USAGE_STORE_KEY) || [];
    const entries = stored.filter(
      (entry: StoredUsageEntry) =>
        entry.model === model &&
        entry.timestamp >= range.start &&
        entry.timestamp <= range.end,
    );

    return this.summarize(entries);
  }

  // info 汇总用量
  private summarize(entries: StoredUsageEntry[]): UsageSummary {
    let totalInputTokens = 0;
    let totalOutputTokens = 0;

    for (const entry of entries) {
      totalInputTokens += entry.inputTokens;
      totalOutputTokens += entry.outputTokens;
    }

    return {
      totalRequests: entries.length,
      totalInputTokens,
      totalOutputTokens,
      totalTokens: totalInputTokens + totalOutputTokens,
    };
  }
}

// info 单例导出
export const usageTracker = new UsageTracker();