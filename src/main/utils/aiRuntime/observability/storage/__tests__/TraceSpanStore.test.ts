/**
 * @jest-environment node
 */
// info TraceSpanStore 单元测试
// info 覆盖：CRUD、查询过滤、clear、registerTraceMeta、容量跟踪、LRU 驱逐

import { beforeEach, describe, expect, it } from '@jest/globals';
import { TraceSpanStore } from '../TraceSpanStore';
import type { SpanEntity } from '../../traceCore/types/config';

// info 构造测试 span — 接受覆盖参数避免每次手写完整对象
function createTestSpan(overrides: Partial<SpanEntity> = {}): SpanEntity {
  return {
    id: overrides.id ?? 'span-1',
    traceId: overrides.traceId ?? 'trace-1',
    topicId: overrides.topicId ?? 'topic-1',
    parentId: overrides.parentId ?? '',
    name: overrides.name ?? 'test.span',
    status: overrides.status ?? 'UNSET',
    kind: overrides.kind ?? 'INTERNAL',
    attributes: overrides.attributes ?? {},
    isEnd: overrides.isEnd ?? true,
    events: overrides.events ?? [],
    startTime: overrides.startTime ?? 0,
    endTime: overrides.endTime ?? null,
    links: overrides.links ?? [],
    usage: overrides.usage,
    modelName: overrides.modelName ?? '',
  };
}

describe('TraceSpanStore', () => {
  // info 每个用例前创建独立 store，避免相互污染
  let store: TraceSpanStore;

  beforeEach(() => {
    store = new TraceSpanStore();
  });

  // info setSpan + getSpan — 写入 span 后能按 id 查询到
  it('setSpan 后 getSpan 返回相同 span', () => {
    const span = createTestSpan({ id: 's1' });
    store.setSpan(span);
    expect(store.getSpan('s1')).toEqual(span);
  });

  it('getSpan 未命中返回 undefined', () => {
    expect(store.getSpan('missing')).toBeUndefined();
  });

  // info getSpans 按 traceId 过滤返回匹配子集
  it('getSpans 按 traceId 返回匹配的 span 子集', () => {
    const s1 = createTestSpan({ id: 's1', traceId: 't1' });
    const s2 = createTestSpan({ id: 's2', traceId: 't1' });
    const s3 = createTestSpan({ id: 's3', traceId: 't2' });
    store.setSpan(s1);
    store.setSpan(s2);
    store.setSpan(s3);
    const result = store.getSpans({ traceId: 't1' }).sort((a, b) => a.id.localeCompare(b.id));
    expect(result).toEqual([s1, s2]);
  });

  // info getSpans 同时按 traceId 和 topicId 过滤
  it('getSpans 同时按 traceId 和 topicId 过滤', () => {
    const s1 = createTestSpan({ id: 's1', traceId: 't1', topicId: 'topic-a' });
    const s2 = createTestSpan({ id: 's2', traceId: 't1', topicId: 'topic-b' });
    store.setSpan(s1);
    store.setSpan(s2);
    expect(store.getSpans({ traceId: 't1', topicId: 'topic-a' })).toEqual([s1]);
  });

  // info getSpans 按 modelName 过滤匹配指定模型的 span
  it('getSpans 按 modelName 过滤匹配指定模型的 span', () => {
    const s1 = createTestSpan({ id: 's1', traceId: 't1', modelName: 'gpt-4' });
    const s2 = createTestSpan({ id: 's2', traceId: 't1', modelName: 'claude' });
    store.setSpan(s1);
    store.setSpan(s2);
    expect(store.getSpans({ traceId: 't1', modelName: 'gpt-4' })).toEqual([s1]);
  });

  // info clearSpans 按 id 数组清除指定 span
  it('clearSpans 删除指定 id 的 span', () => {
    const s1 = createTestSpan({ id: 's1', traceId: 't1' });
    const s2 = createTestSpan({ id: 's2', traceId: 't1' });
    const s3 = createTestSpan({ id: 's3', traceId: 't1' });
    store.setSpan(s1);
    store.setSpan(s2);
    store.setSpan(s3);
    store.clearSpans(['s1', 's3']);
    expect(store.getSpan('s1')).toBeUndefined();
    expect(store.getSpan('s3')).toBeUndefined();
    expect(store.getSpan('s2')).toEqual(s2);
  });

  // info clearSpans 传入不存在的 id 不报错且不影响其他 span
  it('clearSpans 传入不存在的 id 不报错', () => {
    const s1 = createTestSpan({ id: 's1', traceId: 't1' });
    store.setSpan(s1);
    expect(() => store.clearSpans(['missing'])).not.toThrow();
    expect(store.getSpan('s1')).toEqual(s1);
  });

  // info clear 清空所有 span 和 traceMeta
  it('clear 清空所有 span 和 traceMeta', () => {
    store.setSpan(createTestSpan({ id: 's1', traceId: 't1' }));
    store.registerTraceMeta('t1', { topicId: 'topic-1' });
    store.clear();
    expect(store.getSpan('s1')).toBeUndefined();
    expect(store.getSpans({ traceId: 't1' })).toEqual([]);
    expect(store.getTraceMeta('t1')).toBeUndefined();
  });

  // info registerTraceMeta + getTraceMeta — 注册后可查询到
  it('registerTraceMeta 注册后可查询到', () => {
    store.registerTraceMeta('t1', { topicId: 'topic-1', modelName: 'gpt-4' });
    expect(store.getTraceMeta('t1')).toEqual({ topicId: 'topic-1', modelName: 'gpt-4' });
  });

  // info registerTraceMeta 合并已有 meta 不覆盖非空字段
  it('registerTraceMeta 合并已有 meta 不覆盖非空字段', () => {
    store.registerTraceMeta('t1', { topicId: 'topic-1' });
    store.registerTraceMeta('t1', { modelName: 'gpt-4' });
    expect(store.getTraceMeta('t1')).toEqual({ topicId: 'topic-1', modelName: 'gpt-4' });
  });

  it('getTraceMeta 未命中返回 undefined', () => {
    expect(store.getTraceMeta('missing')).toBeUndefined();
  });

  // info setSpan 自动注册 traceMeta（带 topicId 或 modelName 时）
  it('setSpan 自动注册 traceMeta', () => {
    store.setSpan(createTestSpan({ id: 's1', traceId: 't1', topicId: 'topic-1', modelName: 'gpt-4' }));
    expect(store.getTraceMeta('t1')).toEqual({ topicId: 'topic-1', modelName: 'gpt-4' });
  });

  // info 容量跟踪 — 源码未暴露 size 属性，故用 getSpans 数量作为外部可观察信号
  it('span 数量随增删正确变化', () => {
    store.setSpan(createTestSpan({ id: 's1', traceId: 't1' }));
    store.setSpan(createTestSpan({ id: 's2', traceId: 't1' }));
    expect(store.getSpans({ traceId: 't1' })).toHaveLength(2);
    store.clearSpans(['s1']);
    expect(store.getSpans({ traceId: 't1' })).toHaveLength(1);
    store.clear();
    expect(store.getSpans({ traceId: 't1' })).toHaveLength(0);
  });

  // info LRU 驱逐 — 超上限时驱逐最老的已结束 trace
  it('超上限时驱逐最老的已结束 trace', () => {
    const smallStore = new TraceSpanStore(3);
    // info 写入 trace-ta（2 span，已结束）— 为最老的 trace
    smallStore.setSpan(createTestSpan({ id: 'a1', traceId: 'ta', isEnd: true }));
    smallStore.setSpan(createTestSpan({ id: 'a2', traceId: 'ta', isEnd: true }));
    // info 写入 trace-tb（1 span，已结束）
    smallStore.setSpan(createTestSpan({ id: 'b1', traceId: 'tb', isEnd: true }));
    // info 写入 trace-tc（1 span，已结束）— 触发驱逐
    smallStore.setSpan(createTestSpan({ id: 'c1', traceId: 'tc', isEnd: true }));
    // info 最老的 trace-ta 应被整体驱逐
    expect(smallStore.getSpan('a1')).toBeUndefined();
    expect(smallStore.getSpan('a2')).toBeUndefined();
    expect(smallStore.getSpan('b1')).toBeDefined();
    expect(smallStore.getSpan('c1')).toBeDefined();
  });

  // info LRU 驱逐 — in-flight trace（含未结束 span）不被驱逐
  it('in-flight trace 不被驱逐', () => {
    const smallStore = new TraceSpanStore(2);
    // info trace-ta 含未结束 span，处于 in-flight 状态
    smallStore.setSpan(createTestSpan({ id: 'a1', traceId: 'ta', isEnd: false }));
    smallStore.setSpan(createTestSpan({ id: 'b1', traceId: 'tb', isEnd: true }));
    // info 触发驱逐，但 trace-ta 仍 in-flight 不可驱逐，应驱逐 trace-tb
    smallStore.setSpan(createTestSpan({ id: 'c1', traceId: 'tc', isEnd: true }));
    expect(smallStore.getSpan('a1')).toBeDefined();
    expect(smallStore.getSpan('b1')).toBeUndefined();
  });

  // info getSpans 按 traceId 索引取候选集，不返回其他 trace 的 span
  it('getSpans 只返回目标 trace 的 span', () => {
    store.setSpan(createTestSpan({ id: 'a1', traceId: 'ta' }));
    store.setSpan(createTestSpan({ id: 'a2', traceId: 'ta' }));
    store.setSpan(createTestSpan({ id: 'b1', traceId: 'tb' }));
    store.setSpan(createTestSpan({ id: 'c1', traceId: 'tc' }));
    const result = store.getSpans({ traceId: 'ta' });
    expect(result.map((span) => span.id).sort()).toEqual(['a1', 'a2']);
  });

  // info getSpans 支持 limit 有界查询
  it('getSpans 按 limit 截断返回条数', () => {
    store.setSpan(createTestSpan({ id: 's1', traceId: 't1' }));
    store.setSpan(createTestSpan({ id: 's2', traceId: 't1' }));
    store.setSpan(createTestSpan({ id: 's3', traceId: 't1' }));
    expect(store.getSpans({ traceId: 't1', limit: 2 })).toHaveLength(2);
    expect(store.getSpans({ traceId: 't1', limit: 0 })).toHaveLength(0);
  });

  // info getTraceIdsByTopic 走 topic 索引，并支持 limit
  it('getTraceIdsByTopic 返回会话关联 trace 且支持 limit', () => {
    store.setSpan(createTestSpan({ id: 'a1', traceId: 'ta', topicId: 'topic-1' }));
    store.setSpan(createTestSpan({ id: 'b1', traceId: 'tb', topicId: 'topic-1' }));
    store.setSpan(createTestSpan({ id: 'c1', traceId: 'tc', topicId: 'topic-2' }));
    store.registerTraceMeta('td', { topicId: 'topic-1' });
    expect(store.getTraceIdsByTopic('topic-1').sort()).toEqual(['ta', 'tb', 'td']);
    expect(store.getTraceIdsByTopic('topic-1', 2)).toHaveLength(2);
    expect(store.getTraceIdsByTopic('topic-1', 0)).toEqual([]);
    expect(store.getTraceIdsByTopic('missing')).toEqual([]);
  });

  // info clearTrace 清空整体 trace 后同步清理 topic 索引
  it('clearTrace 后 topic 索引不再返回已清空的 trace', () => {
    store.setSpan(createTestSpan({ id: 'a1', traceId: 'ta', topicId: 'topic-1' }));
    store.clearTrace('ta');
    expect(store.getTraceIdsByTopic('topic-1')).toEqual([]);
    expect(store.getTraceMeta('ta')).toBeUndefined();
  });

  // info 分页遍历完整 trace 且不重复
  it('getSpanPage 分页遍历完整 trace 且不重复', () => {
    const ids = ['s1', 's2', 's3', 's4', 's5'];
    for (const id of ids) store.setSpan(createTestSpan({ id, traceId: 't1' }));

    const collected: string[] = [];
    let cursor: number | undefined;
    let hasMore = true;
    while (hasMore) {
      const page = store.getSpanPage({ traceId: 't1', limit: 2, cursor });
      collected.push(...page.spans.map((span) => span.id));
      hasMore = page.hasMore;
      cursor = page.nextCursor ?? undefined;
    }

    expect(collected).toEqual(ids);
    expect(new Set(collected).size).toBe(ids.length);
  });

  // info 游标在追加新 span 后保持稳定
  it('getSpanPage 游标在追加后保持稳定', () => {
    store.setSpan(createTestSpan({ id: 'a', traceId: 't1' }));
    store.setSpan(createTestSpan({ id: 'b', traceId: 't1' }));
    const first = store.getSpanPage({ traceId: 't1', limit: 1 });
    expect(first.spans.map((span) => span.id)).toEqual(['a']);

    store.setSpan(createTestSpan({ id: 'c', traceId: 't1' }));
    const second = store.getSpanPage({ traceId: 't1', limit: 1, cursor: first.nextCursor ?? undefined });
    expect(second.spans.map((span) => span.id)).toEqual(['b']);

    const third = store.getSpanPage({ traceId: 't1', limit: 1, cursor: second.nextCursor ?? undefined });
    expect(third.spans.map((span) => span.id)).toEqual(['c']);
    expect(third.hasMore).toBe(false);
  });

  // info 更新已有 span 不重复返回，已删除 span 自动跳过
  it('getSpanPage 更新不重复且跳过已删除 span', () => {
    store.setSpan(createTestSpan({ id: 'a', traceId: 't1', name: 'old-a' }));
    store.setSpan(createTestSpan({ id: 'b', traceId: 't1' }));
    const first = store.getSpanPage({ traceId: 't1', limit: 1 });
    expect(first.spans[0].name).toBe('old-a');

    store.setSpan(createTestSpan({ id: 'a', traceId: 't1', name: 'new-a' }));
    store.deleteSpan('a');
    store.setSpan(createTestSpan({ id: 'c', traceId: 't1' }));

    const rest = store.getSpanPage({ traceId: 't1', limit: 10, cursor: first.nextCursor ?? undefined });
    expect(rest.spans.map((span) => span.id)).toEqual(['b', 'c']);
  });

  // info 旧查询入口与分页首屏结果一致
  it('getSpans 旧入口与分页首屏结果一致', () => {
    for (const id of ['s1', 's2', 's3']) store.setSpan(createTestSpan({ id, traceId: 't1' }));
    const page = store.getSpanPage({ traceId: 't1', limit: 2 });
    expect(store.getSpans({ traceId: 't1', limit: 2 })).toEqual(page.spans);
  });
});
