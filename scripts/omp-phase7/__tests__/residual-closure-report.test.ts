import fs from 'node:fs';
import path from 'node:path';
import {
  createTempRoot,
  makeResidual,
  makeUnit,
  removeTempRoots,
  writeFile,
} from './helpers/residual-closure-fixture';
import {
  buildResidualClosureReport,
  renderResidualClosureJson,
  renderResidualClosureMarkdown,
  runResidualClosure,
} from '../residual-closure';

/** 构造固定报告元信息。 */
function fixedMeta() {
  return {
    generatedAt: '2026-11-20T00:00:00.000Z',
    git: { commit: 'abc1234', branch: 'test' },
    rootName: 'fixture',
  };
}

describe('residual closure rendering', () => {
  afterAll(() => {
    removeTempRoots();
  });

  it('渲染 JSON 与 Markdown 并标明证据口径', () => {
    /** 临时仓库。 */
    const root = createTempRoot();
    writeFile(root, 'evidence/closed.md');
    /** 单元夹具。 */
    const units = [
      makeUnit({
        id: 'phase7:WS-A',
        title: '闭环单元',
        status: 'implemented',
        evidencePaths: ['evidence/closed.md'],
        residualId: 'R-CLOSED-01',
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
      makeResidual({ id: 'R-DEFER-01', owner: 'WS-71' }),
    ];
    /** 报告。 */
    const report = buildResidualClosureReport({ root, residuals, units, ...fixedMeta() });
    /** JSON 文本。 */
    const json = renderResidualClosureJson(report);
    /** Markdown 文本。 */
    const markdown = renderResidualClosureMarkdown(report);
    /** 解析后的 JSON。 */
    const parsed = JSON.parse(json) as { schemaVersion: number; items: unknown[] };
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.items).toHaveLength(2);
    expect(json.endsWith('\n')).toBe(true);
    expect(markdown).toContain('# 七期残余收口证据报告');
    expect(markdown).toContain('未获得可核验证据的残余不得视为关闭');
    expect(markdown).toContain('R-CLOSED-01');
    expect(markdown).toContain('已关闭');
    expect(markdown).toContain('1/1');
    expect(markdown).toContain('范围暂缓残余');
    expect(markdown).toContain('R-DEFER-01');
  });

  it('未知残余引用在 Markdown 中显式提示', () => {
    /** 临时仓库。 */
    const root = createTempRoot();
    /** 单元夹具引用了未登记残余。 */
    const units = [
      makeUnit({
        id: 'phase7:WS-B',
        status: 'partial',
        residualId: 'R-UNKNOWN-01',
      }),
    ];
    /** 残余夹具。 */
    const residuals = [makeResidual({ id: 'R-OPEN-01', owner: 'WS-B' })];
    /** 报告。 */
    const report = buildResidualClosureReport({ root, residuals, units, ...fixedMeta() });
    /** Markdown 文本。 */
    const markdown = renderResidualClosureMarkdown(report);
    expect(markdown).toContain('未知残余引用');
    expect(markdown).toContain('R-UNKNOWN-01');
  });

  it('运行器写出 JSON 与 Markdown 文件', () => {
    /** 临时仓库。 */
    const root = createTempRoot();
    /** JSON 输出路径。 */
    const outFile = path.join(root, 'out', 'residual-closure.json');
    /** Markdown 输出路径。 */
    const reportFile = path.join(root, 'out', 'residual-closure.md');
    /** 运行结果。 */
    const result = runResidualClosure({ root, outFile, reportFile, help: false });
    expect(result.exitCode).toBe(0);
    expect(result.report.summary.total).toBe(23);
    expect(fs.existsSync(outFile)).toBe(true);
    expect(fs.existsSync(reportFile)).toBe(true);
    /** 解析后的 JSON。 */
    const parsed = JSON.parse(fs.readFileSync(outFile, 'utf8')) as { schemaVersion: number };
    expect(parsed.schemaVersion).toBe(1);
    expect(fs.readFileSync(reportFile, 'utf8')).toContain('七期残余收口证据报告');
  });
});
