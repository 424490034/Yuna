/**
 * Wave 6 交互能力单测
 *
 * 覆盖：上下文报告来源归因。
 */
import {
  aggregateByKind,
  buildContextReport,
  type ContextSourceUsage,
} from '../contextReportCore';

describe('上下文报告（T6.3）', () => {
  const usages: ContextSourceUsage[] = [
    { kind: 'system', source: 'system-prompt', tokens: 300 },
    { kind: 'tools', source: 'tool-definitions', tokens: 500 },
    { kind: 'history', source: 'messages', tokens: 200 },
  ];

  it('按 token 降序并给出占比', () => {
    const report = buildContextReport(usages);
    expect(report.totalTokens).toBe(1000);
    expect(report.entries[0].source).toBe('tool-definitions');
    expect(report.entries[0].percent).toBeCloseTo(0.5);
    expect(report.message).toContain('工具定义');
  });

  it('可回答「谁吃满上下文」', () => {
    const report = buildContextReport(usages, { topN: 1 });
    expect(report.entries).toHaveLength(1);
    expect(report.topSource?.tokens).toBe(500);
  });

  it('空上下文不报错', () => {
    const report = buildContextReport([]);
    expect(report.totalTokens).toBe(0);
    expect(report.entries).toEqual([]);
    expect(report.message).toContain('为空');
  });

  it('按类型聚合', () => {
    const aggregated = aggregateByKind(usages);
    expect(aggregated.tools).toBe(500);
    expect(aggregated.history).toBe(200);
    expect(aggregated.memory).toBe(0);
  });
});
