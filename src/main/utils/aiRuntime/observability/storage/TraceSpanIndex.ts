// info TraceSpanIndex — trace → span 覆盖索引
// info 维护每个 trace 的有序 span 条目（插入序号单调递增），游标分页无需排序或全量物化
// info 删除采用墓碑标记，保留序号稳定性；长期累积时按阈值压缩

/** 索引条目 */
export interface TraceSpanIndexEntry {
  /** span ID */
  id: string;
  /** 插入序号（单调递增，作为分页游标） */
  seq: number;
  /** 是否已删除 */
  deleted: boolean;
}

/** 空索引（避免无 trace 时分配） */
const EMPTY_ENTRIES: readonly TraceSpanIndexEntry[] = [];

/** trace → span 有序索引 */
export class TraceSpanIndex {
  // info traceId → 有序条目列表（含墓碑）
  private readonly entriesByTrace = new Map<string, TraceSpanIndexEntry[]>();
  // info spanId → 条目归属，用于 O(1) 删除
  private readonly entryBySpan = new Map<
    string,
    { traceId: string; entry: TraceSpanIndexEntry }
  >();
  // info traceId → 存活条目数
  private readonly liveCounts = new Map<string, number>();

  /** 新增索引条目 */
  add(traceId: string, spanId: string, seq: number): void {
    let entries = this.entriesByTrace.get(traceId);
    if (!entries) {
      entries = [];
      this.entriesByTrace.set(traceId, entries);
    }
    const entry: TraceSpanIndexEntry = { id: spanId, seq, deleted: false };
    entries.push(entry);
    this.entryBySpan.set(spanId, { traceId, entry });
    this.liveCounts.set(traceId, (this.liveCounts.get(traceId) ?? 0) + 1);
  }

  /** 判断 span 是否已在索引中 */
  has(spanId: string): boolean {
    return this.entryBySpan.has(spanId);
  }

  /** 获取 trace 的有序条目列表 */
  entriesOf(traceId: string): readonly TraceSpanIndexEntry[] {
    return this.entriesByTrace.get(traceId) ?? EMPTY_ENTRIES;
  }

  /** 获取 trace 的存活条目数 */
  liveCount(traceId: string): number {
    return this.liveCounts.get(traceId) ?? 0;
  }

  /** 遍历所有 traceId */
  traceIds(): IterableIterator<string> {
    return this.entriesByTrace.keys();
  }

  /** 标记删除 span；返回归属 trace 与是否已清空 */
  remove(spanId: string): { traceId: string; empty: boolean } | undefined {
    const record = this.entryBySpan.get(spanId);
    if (!record) return undefined;
    this.entryBySpan.delete(spanId);
    record.entry.deleted = true;
    const remaining = (this.liveCounts.get(record.traceId) ?? 1) - 1;
    if (remaining <= 0) {
      this.drop(record.traceId);
      return { traceId: record.traceId, empty: true };
    }
    this.liveCounts.set(record.traceId, remaining);
    this.compactIfNeeded(record.traceId);
    return { traceId: record.traceId, empty: false };
  }

  /** 删除某个 trace 的全部索引 */
  drop(traceId: string): void {
    const entries = this.entriesByTrace.get(traceId);
    if (entries) {
      for (const entry of entries) {
        this.entryBySpan.delete(entry.id);
      }
      this.entriesByTrace.delete(traceId);
    }
    this.liveCounts.delete(traceId);
  }

  /** 二分查找首个 seq 大于游标的条目下标 */
  firstIndexAfter(traceId: string, cursor?: number): number {
    if (cursor === undefined) return 0;
    const entries = this.entriesByTrace.get(traceId);
    if (!entries || entries.length === 0) return 0;
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (entries[mid].seq <= cursor) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return low;
  }

  /** 清空全部索引 */
  clear(): void {
    this.entriesByTrace.clear();
    this.entryBySpan.clear();
    this.liveCounts.clear();
  }

  /** 墓碑过半时压缩条目列表（保留存活条目的 seq 顺序） */
  private compactIfNeeded(traceId: string): void {
    const entries = this.entriesByTrace.get(traceId);
    if (!entries || entries.length < 64) return;
    let deletedCount = 0;
    for (const entry of entries) {
      if (entry.deleted) deletedCount += 1;
    }
    if (deletedCount * 2 < entries.length) return;
    this.entriesByTrace.set(
      traceId,
      entries.filter((entry) => !entry.deleted),
    );
  }
}
