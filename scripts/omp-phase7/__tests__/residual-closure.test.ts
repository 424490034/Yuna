import {
  createTempRoot,
  makeResidual,
  makeUnit,
  removeTempRoots,
  writeFile,
} from './helpers/residual-closure-fixture';
import { buildResidualClosureReport } from '../residual-closure';
import { PHASE7_RESIDUALS, PHASE7_UNITS } from '../manifest';

/** 构造固定报告元信息。 */
function fixedMeta(rootName = 'fixture') {
  return {
    generatedAt: '2026-11-20T00:00:00.000Z',
    git: { commit: 'abc1234', branch: 'test' },
    rootName,
  };
}

describe('residual closure status mapping', () => {
  afterAll(() => {
    removeTempRoots();
  });

  it('按证据映射 closed/partial/open/deferred', () => {
    /** 临时仓库。 */
    const root = createTempRoot();
    writeFile(root, 'evidence/closed.md');
    writeFile(root, 'evidence/partial.md');
    writeFile(root, 'src/a.ts');
    /** 单元夹具。 */
    const units = [
      makeUnit({
        id: 'phase7:WS-A',
        title: '闭环单元',
        status: 'implemented',
        localCandidates: ['src/a.ts'],
        evidencePaths: ['evidence/closed.md'],
        residualId: 'R-CLOSED-01',
      }),
      makeUnit({
        id: 'phase7:WS-B',
        title: '部分单元',
        status: 'partial',
        evidencePaths: ['evidence/partial.md', 'evidence/missing.md'],
        residualId: 'R-PARTIAL-01',
      }),
      makeUnit({
        id: 'phase7:WS-C',
        title: '未开工单元',
        status: 'planned',
        residualId: 'R-OPEN-01',
      }),
      makeUnit({
        id: 'phase7:WS-71',
        title: '暂缓单元',
        status: 'planned',
        residualId: 'R-DEFER-01',
      }),
    ];
    /** 残余夹具。 */
    const residuals = [
      makeResidual({ id: 'R-CLOSED-01', owner: 'WS-A' }),
      makeResidual({ id: 'R-PARTIAL-01', owner: 'WS-B' }),
      makeResidual({ id: 'R-OPEN-01', owner: 'WS-C' }),
      makeResidual({ id: 'R-DEFER-01', owner: 'WS-71', type: '形态适配' }),
      makeResidual({ id: 'R-DEFER-02', owner: 'WS-99', type: '范围暂缓' }),
    ];
    /** 报告。 */
    const report = buildResidualClosureReport({ root, residuals, units, ...fixedMeta() });
    /** 状态查询。 */
    const statusOf = (id: string) => report.items.find((item) => item.id === id)?.status;
    expect(statusOf('R-CLOSED-01')).toBe('closed');
    expect(statusOf('R-PARTIAL-01')).toBe('partial');
    expect(statusOf('R-OPEN-01')).toBe('open');
    expect(statusOf('R-DEFER-01')).toBe('deferred');
    expect(statusOf('R-DEFER-02')).toBe('deferred');
    expect(report.summary).toEqual({ total: 5, closed: 1, partial: 1, open: 1, deferred: 2 });
    expect(report.items.find((item) => item.id === 'R-DEFER-02')?.deferred).toBe(true);
  });

  it('缺失或空证据不会宣称关闭', () => {
    /** 临时仓库。 */
    const root = createTempRoot();
    writeFile(root, 'evidence/empty.md', '');
    /** 单元夹具。 */
    const units = [
      makeUnit({
        id: 'phase7:WS-D',
        status: 'implemented',
        evidencePaths: ['evidence/missing.md'],
        residualId: 'R-MISSING-01',
      }),
      makeUnit({
        id: 'phase7:WS-E',
        status: 'implemented',
        evidencePaths: ['evidence/empty.md'],
        residualId: 'R-EMPTY-01',
      }),
    ];
    /** 残余夹具。 */
    const residuals = [
      makeResidual({ id: 'R-MISSING-01', owner: 'WS-D' }),
      makeResidual({ id: 'R-EMPTY-01', owner: 'WS-E' }),
    ];
    /** 报告。 */
    const report = buildResidualClosureReport({ root, residuals, units, ...fixedMeta() });
    /** 缺失证据项。 */
    const missing = report.items.find((item) => item.id === 'R-MISSING-01');
    /** 空证据项。 */
    const empty = report.items.find((item) => item.id === 'R-EMPTY-01');
    expect(missing?.status).toBe('open');
    expect(missing?.reasons.join(' ')).toContain('缺失证据');
    expect(empty?.status).toBe('open');
    expect(empty?.reasons.join(' ')).toContain('空证据');
    expect(report.summary.closed).toBe(0);
  });

  it('未知残余与未匹配负责单元保持 open', () => {
    /** 临时仓库。 */
    const root = createTempRoot();
    writeFile(root, 'evidence/ok.md');
    /** 单元夹具引用了未登记残余。 */
    const units = [
      makeUnit({
        id: 'phase7:WS-F',
        status: 'implemented',
        evidencePaths: ['evidence/ok.md'],
        residualId: 'R-UNKNOWN-01',
      }),
    ];
    /** 残余夹具只登记了无主项。 */
    const residuals = [makeResidual({ id: 'R-OPEN-02', owner: 'WS-404' })];
    /** 报告。 */
    const report = buildResidualClosureReport({ root, residuals, units, ...fixedMeta() });
    /** 无主残余项。 */
    const orphan = report.items.find((item) => item.id === 'R-OPEN-02');
    expect(report.unknownResidualIds).toEqual(['R-UNKNOWN-01']);
    expect(orphan?.status).toBe('open');
    expect(orphan?.units).toEqual([]);
    expect(orphan?.reasons.join(' ')).toContain('未匹配到负责单元');
  });

  it('默认清单解析 23 项并标记 WS-71/WS-76 暂缓', () => {
    /** 临时仓库。 */
    const root = createTempRoot();
    /** 报告。 */
    const report = buildResidualClosureReport({
      root,
      residuals: PHASE7_RESIDUALS,
      units: PHASE7_UNITS,
      ...fixedMeta('empty-fixture'),
    });
    /** 暂缓残余 ID。 */
    const deferredIds = report.items.filter((item) => item.deferred).map((item) => item.id);
    expect(report.summary.total).toBe(23);
    expect(report.items).toHaveLength(23);
    expect(deferredIds).toEqual(
      expect.arrayContaining(['R-WS71-01', 'R-WS76-01', 'R-TUI-01', 'R-CURSOR-01']),
    );
    expect(report.unknownResidualIds).toEqual([]);
    expect(report.items.every((item) => item.status !== 'closed')).toBe(true);
    expect(report.items.find((item) => item.id === 'R-EXTERNAL-HOST-01')?.status).toBe('open');
  });
});
