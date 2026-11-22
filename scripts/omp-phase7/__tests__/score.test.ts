import { assessUnit, scoreReport } from '../score';
import type { Phase7Domain, Phase7Unit, UnitScanResult } from '../types';

/** 构造测试域。 */
function createDomains(): Phase7Domain[] {
  return [
    { id: 'core', title: 'core', weight: 40, baselinePercent: 100, targetPercent: 100 },
    { id: 'ide', title: 'ide', weight: 25, baselinePercent: 96, targetPercent: 99 },
    { id: 'browser', title: 'browser', weight: 15, baselinePercent: 92, targetPercent: 98 },
    { id: 'cli', title: 'cli', weight: 10, baselinePercent: 10, targetPercent: 90 },
    { id: 'special', title: 'special', weight: 10, baselinePercent: 5, targetPercent: 92 },
  ];
}

/** 构造测试单元。 */
function createUnit(overrides: Partial<Phase7Unit> = {}): Phase7Unit {
  return {
    id: 'remaining:test',
    kind: 'remaining',
    title: 'test',
    domain: 'core',
    localCandidates: ['src/a.ts'],
    evidencePaths: ['docs/e.md'],
    status: 'implemented',
    ...overrides,
  };
}

/** 构造扫描结果。 */
function createScan(overrides: Partial<UnitScanResult> = {}): UnitScanResult {
  return {
    unitId: 'remaining:test',
    localFound: ['src/a.ts'],
    localMissing: [],
    evidenceOk: ['docs/e.md'],
    evidenceMissing: [],
    evidenceEmpty: [],
    upstreamVerified: false,
    upstreamFileCount: 0,
    upstreamBytes: 0,
    warnings: [],
    ...overrides,
  };
}

describe('assessUnit', () => {
  it('候选和证据齐全时判为 implemented', () => {
    const result = assessUnit(createUnit(), createScan());
    expect(result.status).toBe('implemented');
    expect(result.delivered).toBe(true);
  });

  it('没有候选时判为 planned', () => {
    const result = assessUnit(createUnit({ localCandidates: [] }), createScan({ localFound: [] }));
    expect(result.status).toBe('planned');
    expect(result.delivered).toBe(false);
  });

  it('候选存在但证据为空时判为 partial', () => {
    const result = assessUnit(
      createUnit(),
      createScan({ evidenceOk: [], evidenceEmpty: ['docs/e.md'] }),
    );
    expect(result.status).toBe('partial');
    expect(result.delivered).toBe(false);
  });

  it('adapted 必须有残余 ID', () => {
    const withResidual = assessUnit(
      createUnit({ status: 'adapted', residualId: 'R-TUI-01' }),
      createScan(),
    );
    expect(withResidual.status).toBe('adapted');
    expect(withResidual.delivered).toBe(true);
    const withoutResidual = assessUnit(createUnit({ status: 'adapted' }), createScan());
    expect(withoutResidual.status).toBe('partial');
    expect(withoutResidual.delivered).toBe(false);
  });

  it('excluded 必须保留排除状态', () => {
    const result = assessUnit(
      createUnit({ status: 'excluded', residualId: 'R-PKG-BASE-01', localCandidates: [] }),
      createScan({ localFound: [] }),
    );
    expect(result.status).toBe('excluded');
    expect(result.delivered).toBe(false);
  });

  it('manifest 标记 partial 时不因候选和证据升级', () => {
    const result = assessUnit(createUnit({ status: 'partial' }), createScan());
    expect(result.status).toBe('partial');
    expect(result.delivered).toBe(false);
  });

  it('manifest 标记 planned 时不自动升级', () => {
    const result = assessUnit(createUnit({ status: 'planned' }), createScan());
    expect(result.status).toBe('planned');
    expect(result.delivered).toBe(false);
  });
});

describe('scoreReport', () => {
  it('按域基线计算 79.3 分和目标差 18.35', () => {
    const units = [createUnit()];
    const scans = [createScan()];
    const summary = scoreReport({ units, scans, domains: createDomains() });
    expect(summary.weightedScore).toBeCloseTo(79.3);
    expect(summary.targetScore).toBeCloseTo(97.65);
    expect(summary.targetGap).toBeCloseTo(18.35);
    expect(summary.scoreBasis).toBe('estimated-baseline');
  });

  it('统计交付率、处置率和状态数量', () => {
    const units = [
      createUnit({ id: 'remaining:a' }),
      createUnit({ id: 'remaining:b', localCandidates: [] }),
      createUnit({ id: 'remaining:c', localCandidates: [] }),
    ];
    const scans = [
      createScan({ unitId: 'remaining:a' }),
      createScan({ unitId: 'remaining:b', localFound: [] }),
      createScan({ unitId: 'remaining:c', localFound: [] }),
    ];
    const summary = scoreReport({ units, scans, domains: createDomains() });
    expect(summary.counts.total).toBe(3);
    expect(summary.counts.delivered).toBe(1);
    expect(summary.counts.planned).toBe(2);
    expect(summary.deliveryRate).toBeCloseTo(1 / 3);
    expect(summary.dispositionRate).toBe(1);
    expect(summary.remainingDispositionRate).toBe(1);
  });

  it('域权重不是 100 时抛错', () => {
    expect(() =>
      scoreReport({
        units: [createUnit()],
        scans: [createScan()],
        domains: createDomains().map((domain) =>
          domain.id === 'core' ? { ...domain, weight: 30 } : domain,
        ),
      }),
    ).toThrow('域权重合计');
  });
});
