/**
 * recallStatsCore / 自进化召回 单测：
 * 使用统计合并与容错、置信门控（断层+使用背书跳过 LLM）、打分融合（使用续命加权）。
 */
import {
  isConfidentHeuristicSelection,
  mergeRecallUsage,
  parseRecallStats,
  CONFIDENT_MIN_USES,
  CONFIDENT_SCORE_GAP,
} from '../recallStatsCore';
import { scoreMemoryCandidate } from '../relevantMemoryCore';
import { selectHeuristically } from '../recallSelectCore';

describe('parseRecallStats（侧车容错）', () => {
  it('合法内容解析为 byFile 映射', () => {
    const raw = JSON.stringify({
      version: 1,
      byFile: { 'a.md': { uses: 3, lastUsedAt: '2026-10-19T00:00:00.000Z' } },
    });
    const parsed = parseRecallStats(raw);
    expect(parsed.byFile['a.md']).toEqual({ uses: 3, lastUsedAt: '2026-10-19T00:00:00.000Z' });
  });

  it('非法 JSON/缺字段/异常条目逐项容错回退空侧车', () => {
    expect(parseRecallStats('not-json').byFile).toEqual({});
    expect(parseRecallStats('{"byFile": "x"}').byFile).toEqual({});
    expect(parseRecallStats('{"byFile":{"a.md":{"uses":-1}}}').byFile).toEqual({});
  });
});

describe('mergeRecallUsage（使用反馈合并）', () => {
  it('选中条目 uses+1 且 lastUsedAt 刷新；未选中条目保留', () => {
    const existing = {
      version: 1 as const,
      byFile: {
        'a.md': { uses: 2, lastUsedAt: '2026-01-01T00:00:00.000Z' },
        'b.md': { uses: 1, lastUsedAt: '2026-01-01T00:00:00.000Z' },
      },
    };
    const merged = mergeRecallUsage(existing, ['a.md', 'c.md'], '2026-10-19T12:00:00.000Z');
    expect(merged.byFile['a.md']).toEqual({ uses: 3, lastUsedAt: '2026-10-19T12:00:00.000Z' });
    expect(merged.byFile['b.md'].uses).toBe(1);
    expect(merged.byFile['c.md']).toEqual({ uses: 1, lastUsedAt: '2026-10-19T12:00:00.000Z' });
  });

  it('重复选中同一文件只计一次（Set 去重）', () => {
    const merged = mergeRecallUsage(undefined, ['a.md', 'a.md'], '2026-10-19T12:00:00.000Z');
    expect(merged.byFile['a.md'].uses).toBe(1);
  });
});

describe('isConfidentHeuristicSelection（置信门控）', () => {
  const scores = (vals: number[]): Array<{ filename: string; score: number }> =>
    vals.map((v, i) => ({ filename: `f${i}.md`, score: v }));

  it('topK 全有使用背书 + 分数断层 → 置信（跳过 LLM）', () => {
    expect(
      isConfidentHeuristicSelection({
        scores: scores([10, 8, 6, 3.5, 3, 2]),
        topK: 3,
        usesByFile: new Map([
          ['f0.md', 3],
          ['f1.md', 1],
          ['f2.md', 5],
        ]),
      }),
    ).toBe(true);
  });

  it('topK 末位与下一名分数胶着 → 不置信（走 LLM 校准）', () => {
    expect(
      isConfidentHeuristicSelection({
        scores: scores([10, 8, 6, 5.5, 3, 2]),
        topK: 3,
        usesByFile: new Map([
          ['f0.md', 3],
          ['f1.md', 1],
          ['f2.md', 5],
        ]),
      }),
    ).toBe(false);
  });

  it('topK 内存在零使用新条目 → 不置信（LLM 校准新记忆）', () => {
    expect(
      isConfidentHeuristicSelection({
        scores: scores([10, 8, 6, 2, 1, 0.5]),
        topK: 3,
        usesByFile: new Map([
          ['f0.md', 3],
          ['f1.md', 1],
          // f2.md 无使用统计（新条目）
        ]),
      }),
    ).toBe(false);
  });

  it('候选数 ≤ topK 时不判定（全选无争议，交由调用方短路）', () => {
    expect(
      isConfidentHeuristicSelection({
        scores: scores([10, 8]),
        topK: 3,
        usesByFile: new Map([
          ['f0.md', 3],
          ['f1.md', 3],
        ]),
      }),
    ).toBe(false);
  });

  it('门控常量语义：断层阈值 2 / 使用下限 1', () => {
    expect(CONFIDENT_SCORE_GAP).toBe(2);
    expect(CONFIDENT_MIN_USES).toBe(1);
  });
});

describe('scoreMemoryCandidate 使用增益（使用续命）', () => {
  const baseInput = {
    query: '罗盘 航海',
    name: '航海罗盘使用心得.md',
    type: 'project' as const,
    ageDays: 1,
    keywordHits: 2,
    nowMs: 1_700_000_000_000,
  };

  it('被选中过的记忆按使用次数对数增益且封顶', () => {
    const noUse = scoreMemoryCandidate(baseInput);
    const usedOnce = scoreMemoryCandidate({ ...baseInput, useCount: 1 });
    const usedMany = scoreMemoryCandidate({ ...baseInput, useCount: 500 });
    expect(usedOnce).toBeGreaterThan(noUse);
    // 对数增益封顶 3：500 次 vs 100 次不再增加
    const used100 = scoreMemoryCandidate({ ...baseInput, useCount: 100 });
    expect(usedMany).toBe(used100);
  });

  it('最近被选中的记忆获得「使用续命」分型 Weibull 权重', () => {
    const now = 1_700_000_000_000;
    const fresh = scoreMemoryCandidate({
      ...baseInput,
      useCount: 2,
      lastUsedAtMs: now - 60_000,
      nowMs: now,
    });
    const stale = scoreMemoryCandidate({
      ...baseInput,
      useCount: 2,
      lastUsedAtMs: now - 24 * 30 * 3_600_000,
      nowMs: now,
    });
    expect(fresh).toBeGreaterThan(stale);
  });
});

describe('selectHeuristically 使用统计透传', () => {
  it('使用背书改变同分候选的名次（自进化生效）', () => {
    const now = 1_700_000_000_000;
    const candidates = [
      {
        filename: 'a.md',
        description: '罗盘 航海 说明',
        type: 'project' as const,
        mtimeMs: now - 1000,
        useCount: 10,
        lastUsedAtMs: now - 60_000,
      },
      {
        filename: 'b.md',
        description: '罗盘 航海 说明',
        type: 'project' as const,
        mtimeMs: now - 1000,
      },
    ];
    const picked = selectHeuristically(candidates, '罗盘 航海', 1, now);
    // 同关键词/同类型/同鲜度：使用背书的 a.md 靠使用增益排前
    expect(picked).toEqual(['a.md']);
  });
});
