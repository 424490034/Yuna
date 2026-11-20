/**
 * 七期运行时真实联调入口：准备夹具、执行用例并写出证据。
 */

import fs from 'node:fs';
import path from 'node:path';
import { createSettings, createWorkspace, startFixtureServer } from './integration-live-fixtures';
import { runIntegrationCases } from './integration-live-cases';
import type { IntegrationCaseResult } from './integration-live-support';

/** 联调报告 */
interface IntegrationReport {
  /** 报告版本 */
  schemaVersion: 1;
  /** 生成时间 */
  generatedAt: string;
  /** 工作区 */
  workspace: string;
  /** 用例结果 */
  cases: IntegrationCaseResult[];
  /** 汇总 */
  summary: { total: number; passed: number; failed: number };
}

/** 生成 Markdown 报告 */
function renderMarkdown(report: IntegrationReport): string {
  const lines = [
    '# 七期运行时联调报告',
    '',
    `- 生成时间：${report.generatedAt}`,
    `- 工作区：${report.workspace}`,
    `- 用例：${report.summary.total}，通过 ${report.summary.passed}，失败 ${report.summary.failed}`,
    '',
    '| 用例 | 结果 | 耗时 | 说明 |',
    '|---|---|---|---|',
  ];
  for (const item of report.cases) {
    lines.push(
      `| ${item.name} | ${item.ok ? 'PASS' : 'FAIL'} | ${item.durationMs}ms | ${item.detail.split('|').join('\\|')} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** 执行全部联调并写出证据 */
async function main(): Promise<void> {
  const settings = createSettings();
  const workspace = createWorkspace();
  const repo = path.join(workspace, 'repo');
  const fixture = await startFixtureServer();
  let cases: IntegrationCaseResult[] = [];
  try {
    cases = await runIntegrationCases({
      settings,
      workspace,
      repo,
      allowedRoots: [repo],
      fixtureUrl: fixture.url,
    });
  } finally {
    await fixture.close();
  }
  const report: IntegrationReport = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    workspace,
    cases,
    summary: {
      total: cases.length,
      passed: cases.filter((item) => item.ok).length,
      failed: cases.filter((item) => !item.ok).length,
    },
  };
  const evidenceDir = path.resolve('docs/omp1期/evidence');
  const outFile = path.join(evidenceDir, 'omp-phase7-integration.json');
  const reportFile = path.join(evidenceDir, 'omp-phase7-integration.md');
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(reportFile, renderMarkdown(report), 'utf8');
  for (const item of report.cases) {
    console.log(`${item.ok ? 'PASS' : 'FAIL'} ${item.name} (${item.durationMs}ms) ${item.detail}`);
  }
  console.log(`integration=${outFile}`);
  console.log(`report=${reportFile}`);
  console.log(`failed=${report.summary.failed}`);
  process.exit(report.summary.failed === 0 ? 0 : 1);
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
