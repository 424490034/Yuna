/** 基线报告生成测试。 */
import { buildReport, renderJson, renderMarkdown } from '../report';
import type { FailureRecord, ShardReport } from '../types';

/** 构造分片结果。 */
function shard(id: number, failed: number, passed: number): ShardReport {
  return {
    id,
    mode: 'count',
    status: failed > 0 ? 'failed' : 'passed',
    durationMs: 1200,
    files: [
      {
        path: `src/main/shard-${id}.test.ts`,
        testCount: failed + passed,
        estimatedMs: 1000,
        durationMs: 1200,
        status: failed > 0 ? 'failed' : 'passed',
      },
    ],
    numTotalTests: failed + passed,
    numPassedTests: passed,
    numFailedTests: failed,
    numPendingTests: 0,
  };
}

/** 构造失败记录。 */
const failures: FailureRecord[] = [
  {
    shardId: 0,
    file: 'src/main/a.test.ts',
    testName: '环境用',
    category: 'environment',
    reason: 'native-dependency',
    message: "Cannot find module 'better-sqlite3'",
  },
  {
    shardId: 1,
    file: 'src/main/b.test.ts',
    testName: '转译用',
    category: 'transpile',
    reason: 'syntax-error',
    message: "SyntaxError: Unexpected token 'export'",
  },
  {
    shardId: 1,
    file: 'src/main/c.test.ts',
    testName: '真实用',
    category: 'true-failure',
    reason: 'assertion',
    message: 'Expected: 1, Received: 2',
  },
];

/** 构造报告输入。 */
function createInput() {
  return {
    generatedAt: '2026-11-22T00:00:00.000Z',
    git: { commit: 'abc1234', branch: 'port/omp-p4-05-full-suite-shards' },
    mode: 'count' as const,
    shards: [shard(0, 1, 2), shard(1, 2, 1)],
    failures,
  };
}

describe('buildReport', () => {
  it('汇总分片与失败归类', () => {
    const report = buildReport(createInput());
    expect(report.schemaVersion).toBe(1);
    expect(report.summary.shardCount).toBe(2);
    expect(report.summary.fileCount).toBe(2);
    expect(report.summary.totalTests).toBe(6);
    expect(report.summary.passed).toBe(3);
    expect(report.summary.failed).toBe(3);
    expect(report.summary.byCategory).toEqual({
      environment: 1,
      transpile: 1,
      'true-failure': 1,
    });
  });

  it('JSON 报告稳定且可解析', () => {
    const first = renderJson(buildReport(createInput()));
    const second = renderJson(buildReport(createInput()));
    expect(first).toBe(second);
    const parsed = JSON.parse(first) as Record<string, unknown>;
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.mode).toBe('count');
  });

  it('Markdown 报告包含汇总、分片与失败归类', () => {
    const markdown = renderMarkdown(buildReport(createInput()));
    expect(markdown).toContain('# 全量测试分片基线报告');
    expect(markdown).toContain('环境失败');
    expect(markdown).toContain('转译失败');
    expect(markdown).toContain('真实失败');
    expect(markdown).toContain('src/main/a.test.ts');
    expect(markdown).toContain('port/omp-p4-05-full-suite-shards');
  });
});
