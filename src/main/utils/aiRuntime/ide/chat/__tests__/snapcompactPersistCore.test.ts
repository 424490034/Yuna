/**
 * snapcompact 归档持久化核心测试 — 载荷构造、摘要一致性、超限丢弃与 compactState 投影
 */
import {
  buildSnapcompactPersistPayload,
  normalizeCompactStatePersistEntry,
  restoreSnapcompactPersisted,
  SNAPCOMPACT_PERSIST_MAX_BYTES,
  toSummaryCache,
  type CompactStatePersistEntry,
} from '../chatContextCore';

/** 构造最小归档载荷 */
function preserveData(): Record<string, unknown> {
  return { snapcompact: { frames: [{ data: 'png' }], totalChars: 10, truncatedChars: 0 } };
}

describe('buildSnapcompactPersistPayload', () => {
  it('归档载荷与摘要齐全时返回持久化载荷', () => {
    const result = buildSnapcompactPersistPayload(
      preserveData(),
      '归档摘要',
      5024,
      '归档摘要',
    );
    expect(result.dropped).toBeUndefined();
    expect(result.payload).toEqual({
      summary: '归档摘要',
      preserveData: preserveData(),
      estimatedImageTokens: 5024,
    });
  });

  it('摘要缺省时回退当前有效摘要', () => {
    const result = buildSnapcompactPersistPayload(preserveData(), undefined, 0, '当前摘要');
    expect(result.payload?.summary).toBe('当前摘要');
  });

  it('无载荷或无摘要时返回空结果', () => {
    expect(buildSnapcompactPersistPayload(undefined, '摘要', 1, '摘要')).toEqual({});
    expect(buildSnapcompactPersistPayload(preserveData(), undefined, 1, undefined)).toEqual({});
  });

  it('序列化超限时标记 dropped 且不返回载荷', () => {
    const oversize = { snapcompact: { text: 'x'.repeat(SNAPCOMPACT_PERSIST_MAX_BYTES) } };
    const result = buildSnapcompactPersistPayload(oversize, '摘要', 1, '摘要');
    expect(result.payload).toBeUndefined();
    expect(result.dropped).toBe(true);
  });
});

describe('restoreSnapcompactPersisted', () => {
  const persisted = {
    summary: '归档摘要',
    preserveData: preserveData(),
    estimatedImageTokens: 5024,
  };

  it('摘要完全一致时恢复载荷', () => {
    expect(restoreSnapcompactPersisted(persisted, '归档摘要')).toEqual(persisted);
  });

  it('摘要不一致或缺失时拒绝恢复', () => {
    expect(restoreSnapcompactPersisted(persisted, '新摘要')).toBeUndefined();
    expect(restoreSnapcompactPersisted(persisted, undefined)).toBeUndefined();
    expect(restoreSnapcompactPersisted(undefined, '归档摘要')).toBeUndefined();
  });
});

describe('normalizeCompactStatePersistEntry', () => {
  it('保留合法基线与 snapcompact 载荷', () => {
    const result = normalizeCompactStatePersistEntry({
      summarizedUpTo: 12,
      lastSummary: '归档摘要',
      lastSummaryAt: 1000,
      snapcompact: {
        summary: '归档摘要',
        preserveData: preserveData(),
        estimatedImageTokens: 5024,
      },
    });
    expect(result.snapcompactDropped).toBeUndefined();
    expect(result.entry?.summarizedUpTo).toBe(12);
    expect(result.entry?.snapcompact?.estimatedImageTokens).toBe(5024);
  });

  it('snapcompact 字段缺失时整体丢弃载荷但保留基线', () => {
    const result = normalizeCompactStatePersistEntry({
      summarizedUpTo: 12,
      lastSummary: '归档摘要',
      snapcompact: { summary: '归档摘要' },
    });
    expect(result.entry?.snapcompact).toBeUndefined();
    expect(result.entry?.summarizedUpTo).toBe(12);
  });

  it('载荷超限时丢弃并标记，基线仍保留', () => {
    const result = normalizeCompactStatePersistEntry({
      summarizedUpTo: 12,
      lastSummary: '归档摘要',
      snapcompact: {
        summary: '归档摘要',
        preserveData: { text: 'x'.repeat(SNAPCOMPACT_PERSIST_MAX_BYTES) },
        estimatedImageTokens: 1,
      },
    });
    expect(result.snapcompactDropped).toBe(true);
    expect(result.entry?.snapcompact).toBeUndefined();
    expect(result.entry?.summarizedUpTo).toBe(12);
  });

  it('旧形状无 snapcompact 时保持零漂移', () => {
    const result = normalizeCompactStatePersistEntry({
      summarizedUpTo: 3,
      lastSummary: '旧摘要',
      lastSummaryAt: 10,
    });
    expect(result).toEqual({
      entry: { summarizedUpTo: 3, lastSummary: '旧摘要', lastSummaryAt: 10 },
    });
  });
});

describe('toSummaryCache', () => {
  it('无基线或摘要时返回 undefined', () => {
    const noBaseline: CompactStatePersistEntry = { lastSummary: '摘要' };
    const noSummary: CompactStatePersistEntry = { summarizedUpTo: 1 };
    expect(toSummaryCache(noBaseline)).toBeUndefined();
    expect(toSummaryCache(noSummary)).toBeUndefined();
    expect(toSummaryCache(undefined)).toBeUndefined();
  });

  it('投影基线并透传 snapcompact 载荷', () => {
    const entry: CompactStatePersistEntry = {
      summarizedUpTo: 2,
      lastSummary: '归档摘要',
      lastSummaryAt: 10,
      snapcompact: {
        summary: '归档摘要',
        preserveData: preserveData(),
        estimatedImageTokens: 5024,
      },
    };
    expect(toSummaryCache(entry)).toMatchObject({
      summarizedUpTo: 2,
      lastSummary: '归档摘要',
      snapcompact: { estimatedImageTokens: 5024 },
    });
  });
});
