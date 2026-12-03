/**
 * 压缩方法顺序单测：默认顺序、非法值过滤、去重与能力过滤。
 */
import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_IDE_COMPACTION_METHOD_ORDER,
  filterIdeCompactionMethodsForReader,
  isManualIdeCompactionMethod,
  planIdeCompactionMethods,
  resolveIdeCompactionMethodOrder,
} from '../compactionMethodOrderCore';

describe('resolveIdeCompactionMethodOrder', () => {
  it('缺失配置回退默认顺序', () => {
    expect(resolveIdeCompactionMethodOrder(undefined)).toEqual([
      ...DEFAULT_IDE_COMPACTION_METHOD_ORDER,
    ]);
  });

  it('过滤非法值并去重，保持首次出现顺序', () => {
    expect(
      resolveIdeCompactionMethodOrder(['shake', 'unknown', 'remote', 'shake', 42]),
    ).toEqual(['shake', 'remote']);
  });

  it('显式空数组表示禁用压缩（不回退默认顺序）', () => {
    expect(resolveIdeCompactionMethodOrder([])).toEqual([]);
  });
});

describe('planIdeCompactionMethods', () => {
  it('按能力剔除 remote 与 snapcompact', () => {
    expect(
      planIdeCompactionMethods(DEFAULT_IDE_COMPACTION_METHOD_ORDER, {
        remote: false,
        snapcompact: false,
      }),
    ).toEqual(['handoff', 'shake', 'soft']);
  });

  it('能力可用时保留全部方法', () => {
    expect(
      planIdeCompactionMethods(DEFAULT_IDE_COMPACTION_METHOD_ORDER, {
        remote: true,
        snapcompact: true,
      }),
    ).toEqual([...DEFAULT_IDE_COMPACTION_METHOD_ORDER]);
  });
});

describe('isManualIdeCompactionMethod', () => {
  it('仅 remote / handoff / soft 可在手动 /compact 中执行', () => {
    expect(isManualIdeCompactionMethod('remote')).toBe(true);
    expect(isManualIdeCompactionMethod('handoff')).toBe(true);
    expect(isManualIdeCompactionMethod('soft')).toBe(true);
    expect(isManualIdeCompactionMethod('snapcompact')).toBe(false);
    expect(isManualIdeCompactionMethod('shake')).toBe(false);
  });
});

describe('filterIdeCompactionMethodsForReader reader-aware 方法序列', () => {
  const manual = {
    automatic: false,
    retryFallback: true,
    currentCanReadNative: false,
    primaryCanReadFallbackNative: false,
  };

  it('手动 /compact 链原样返回（不改变 pinned 语义）', () => {
    expect(
      filterIdeCompactionMethodsForReader(DEFAULT_IDE_COMPACTION_METHOD_ORDER, manual),
    ).toEqual([...DEFAULT_IDE_COMPACTION_METHOD_ORDER]);
  });

  it('自动路径当前模型读不了 native 压缩时剔除 remote', () => {
    expect(
      filterIdeCompactionMethodsForReader(DEFAULT_IDE_COMPACTION_METHOD_ORDER, {
        automatic: true,
        retryFallback: false,
        currentCanReadNative: false,
        primaryCanReadFallbackNative: false,
      }),
    ).toEqual(['snapcompact', 'handoff', 'shake', 'soft']);
  });

  it('回退模型自动压缩且主模型读不了其 native 载荷时剔除 remote', () => {
    expect(
      filterIdeCompactionMethodsForReader(DEFAULT_IDE_COMPACTION_METHOD_ORDER, {
        automatic: true,
        retryFallback: true,
        currentCanReadNative: true,
        primaryCanReadFallbackNative: false,
      }),
    ).toEqual(['snapcompact', 'handoff', 'shake', 'soft']);
  });

  it('主模型可读回退载荷时保留 remote', () => {
    expect(
      filterIdeCompactionMethodsForReader(DEFAULT_IDE_COMPACTION_METHOD_ORDER, {
        automatic: true,
        retryFallback: true,
        currentCanReadNative: true,
        primaryCanReadFallbackNative: true,
      }),
    ).toEqual([...DEFAULT_IDE_COMPACTION_METHOD_ORDER]);
  });

  it('仅剩 remote 时回退到 soft 兜底', () => {
    expect(
      filterIdeCompactionMethodsForReader(['remote'], {
        automatic: true,
        retryFallback: false,
        currentCanReadNative: false,
        primaryCanReadFallbackNative: false,
      }),
    ).toEqual(['soft']);
  });
});
