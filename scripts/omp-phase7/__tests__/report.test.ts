import { PHASE7_DOMAINS, PHASE7_RESIDUALS, PHASE7_UNITS } from '../manifest';
import { buildReport, renderJson, renderMarkdown, renderResidualMarkdown } from '../report';
import { scoreReport } from '../score';
import type { UnitScanResult } from '../types';

/** 构造单元扫描结果。 */
function createScan(unitId: string): UnitScanResult {
  /** 当前单元。 */
  const unit = PHASE7_UNITS.find((item) => item.id === unitId);
  if (!unit) {
    throw new Error(`未知单元: ${unitId}`);
  }
  /** 六期工作流视为已交付。 */
  const delivered = unit.kind === 'phase6-workflow';
  return {
    unitId,
    localFound: delivered ? unit.localCandidates : [],
    localMissing: delivered ? [] : unit.localCandidates,
    evidenceOk: delivered ? unit.evidencePaths : [],
    evidenceMissing: delivered ? [] : unit.evidencePaths,
    evidenceEmpty: [],
    upstreamVerified: false,
    upstreamFileCount: 0,
    upstreamBytes: 0,
    warnings: [],
  };
}

/** 构造报告输入。 */
function createInput() {
  /** 单元扫描。 */
  const scans = PHASE7_UNITS.map((unit) => createScan(unit.id));
  /** 计分结果。 */
  const score = scoreReport({ units: PHASE7_UNITS, scans, domains: PHASE7_DOMAINS });
  return {
    generatedAt: '2026-11-19T00:00:00.000Z',
    git: { commit: 'abc1234', branch: 'port/omp-phase7' },
    reference: { verified: true, commit: '887509b77e', rootName: 'oh-my-pi' },
    units: PHASE7_UNITS,
    scans,
    score,
    residuals: PHASE7_RESIDUALS,
    performance: {
      status: 'referenced-archive' as const,
      rerunRequired: true,
      scenarios: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
      note: 'S7~S14 尚未定义',
    },
  };
}

describe('buildReport', () => {
  it('合并单元、扫描和评估结果', () => {
    const report = buildReport(createInput());
    expect(report.schemaVersion).toBe(1);
    expect(report.units).toHaveLength(61);
    const phase6 = report.units.find((unit) => unit.id === 'phase6:WS-S');
    expect(phase6?.delivered).toBe(true);
    const planned = report.units.find((unit) => unit.id === 'remaining:auto-graph');
    expect(planned?.delivered).toBe(false);
    expect(report.summary.counts.delivered).toBeGreaterThan(0);
  });

  it('JSON 包含基线与性能字段', () => {
    const json = renderJson(buildReport(createInput()));
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.git).toEqual({ commit: 'abc1234', branch: 'port/omp-phase7' });
    expect(parsed.reference).toEqual({
      verified: true,
      commit: '887509b77e',
      rootName: 'oh-my-pi',
    });
    expect(parsed.performance).toMatchObject({
      status: 'referenced-archive',
      rerunRequired: true,
    });
    expect(json).not.toContain('C:\\');
  });

  it('Markdown 包含总览、明细、残余和性能', () => {
    const markdown = renderMarkdown(buildReport(createInput()));
    expect(markdown).toContain('# 七期 Wave 0 基线报告');
    expect(markdown).toContain('61');
    expect(markdown).toContain('加权');
    expect(markdown).toContain('remaining:auto-graph');
    expect(markdown).toContain('R-TUI-01');
    expect(markdown).toContain('referenced-archive');
    expect(markdown).toContain('S7~S14');
  });

  it('同一输入生成稳定结果', () => {
    const first = renderJson(buildReport(createInput()));
    const second = renderJson(buildReport(createInput()));
    expect(first).toBe(second);
  });

  it('残余登记 Markdown 包含全部 ID 与关闭条件', () => {
    const markdown = renderResidualMarkdown(PHASE7_RESIDUALS);
    expect(markdown).toContain('# 七期残余校验报告');
    expect(markdown).toContain('R-TUI-01');
    expect(markdown).toContain('R-CRATES-01');
    expect(markdown).toContain('关闭条件');
  });
});
