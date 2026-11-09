/**
 * reviewResultCore 单测 — 结论解析、问题聚合与门槛判定
 */

import {
  findingReachesGate,
  formatReviewReport,
  mergeReviewerResults,
  parseReviewerOutput,
  parseReviewerVerdict,
  reviewFailsGate,
} from '../reviewResultCore';

describe('parseReviewerVerdict', () => {
  it('锚定结论行优先', () => {
    expect(parseReviewerVerdict('### Verdict: APPROVED')).toBe('approved');
    expect(parseReviewerVerdict('### Verdict: NEEDS_REVISION')).toBe('revision_needed');
  });

  it('未锚定时仅宽松识别 NEEDS_REVISION', () => {
    expect(parseReviewerVerdict('结论 NEEDS_REVISION，需返工')).toBe('revision_needed');
    expect(parseReviewerVerdict('整体看没问题')).toBe('unknown');
  });
});

describe('parseReviewerOutput', () => {
  it('解析问题行与摘要', () => {
    const result = parseReviewerOutput(
      [
        '### Verdict: NEEDS_REVISION',
        '总体实现可行，但存在一处空指针风险。',
        '- P1 | 0.82 | src/a.ts:10-20 | 缺少空值校验 | 当输入为空时崩溃',
        '- P3 | 0.40 | src/b.ts:1 | 命名可优化 | 不影响功能',
      ].join('\n'),
    );
    expect(result.verdict).toBe('revision_needed');
    expect(result.findings).toHaveLength(2);
    expect(result.findings[0]).toEqual({
      priority: 1,
      confidence: 0.82,
      location: 'src/a.ts:10-20',
      title: '缺少空值校验',
      body: '当输入为空时崩溃',
    });
    expect(result.summary).toContain('空指针风险');
  });

  it('无结论行时按问题级别推断', () => {
    expect(parseReviewerOutput('- P1 | 0.9 | src/a.ts:1 | 问题 | 影响').verdict).toBe('revision_needed');
    expect(parseReviewerOutput('- P3 | 0.9 | src/a.ts:1 | 小问题 | 影响').verdict).toBe('approved');
    expect(parseReviewerOutput('没有发现问题').verdict).toBe('approved');
  });

  it('非法置信度夹取到 0.5', () => {
    expect(parseReviewerOutput('- P0 | abc | src/a.ts:1 | 问题 | 影响').findings[0].confidence).toBe(0.5);
  });
});

describe('mergeReviewerResults', () => {
  it('按位置与标题去重并保留更严重项', () => {
    const merged = mergeReviewerResults([
      {
        verdict: 'approved',
        summary: 'A',
        findings: [
          { priority: 2, confidence: 0.5, location: 'src/a.ts:1', title: '问题X', body: '低' },
          { priority: 1, confidence: 0.6, location: 'src/b.ts:2', title: '问题Y', body: '中' },
        ],
      },
      {
        verdict: 'revision_needed',
        summary: 'B',
        findings: [
          { priority: 0, confidence: 0.9, location: 'src/a.ts:1', title: '问题X', body: '高' },
        ],
      },
    ]);
    expect(merged.reviewerCount).toBe(2);
    expect(merged.verdict).toBe('revision_needed');
    expect(merged.findings).toHaveLength(2);
    expect(merged.findings[0]).toMatchObject({ priority: 0, title: '问题X' });
    expect(merged.summary).toContain('A');
    expect(merged.summary).toContain('B');
  });

  it('无阻断项时通过', () => {
    const merged = mergeReviewerResults([
      {
        verdict: 'approved',
        summary: '',
        findings: [{ priority: 2, confidence: 0.8, location: 'src/a.ts:1', title: '小问题', body: '' }],
      },
    ]);
    expect(merged.verdict).toBe('approved');
  });
});

describe('门槛判定', () => {
  it('按优先级门槛阻断', () => {
    const finding = { priority: 1 as const, confidence: 0.9, location: 'a', title: 't', body: 'b' };
    expect(findingReachesGate(finding, 'P0')).toBe(false);
    expect(findingReachesGate(finding, 'P1')).toBe(true);
    expect(findingReachesGate(finding, 'P2')).toBe(true);
  });

  it('revision_needed 且无条目视为阻断', () => {
    expect(reviewFailsGate({ verdict: 'revision_needed', findings: [], summary: '', reviewerCount: 1 }, 'P1')).toBe(true);
    expect(reviewFailsGate({ verdict: 'approved', findings: [], summary: '', reviewerCount: 1 }, 'P1')).toBe(false);
  });
});

describe('formatReviewReport', () => {
  const scope = { fileCount: 2, totalAdded: 10, totalRemoved: 3, excludedCount: 1 };

  it('需修复时列出问题并提示确认', () => {
    const report = formatReviewReport(
      {
        verdict: 'revision_needed',
        findings: [{ priority: 1, confidence: 0.82, location: 'src/a.ts:10-20', title: '空值风险', body: '输入为空时崩溃' }],
        summary: '',
        reviewerCount: 1,
      },
      scope,
    );
    expect(report).toContain('审查结论：需修复');
    expect(report).toContain('[P1] 空值风险');
    expect(report).toContain('置信度 0.82');
    expect(report).toContain('请回复「修复」');
  });

  it('通过时说明无阻断问题', () => {
    const report = formatReviewReport(
      { verdict: 'approved', findings: [], summary: '', reviewerCount: 1 },
      scope,
    );
    expect(report).toContain('审查结论：通过');
    expect(report).toContain('未发现阻断性问题');
    expect(report).not.toContain('请回复「修复」');
  });
});
