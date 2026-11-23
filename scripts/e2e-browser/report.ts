// info 测试报告生成：JSON + Markdown 双格式落盘（node_modules/.cache/yuna-e2e/<时间戳>/）
import * as fs from 'fs';
import * as path from 'path';

// info 单条用例结果（与 cases/browserControlRunner.ts 的 BrowserCaseResult 对齐）
export interface ReportCase {
  id: string;
  name: string;
  level: 'L1' | 'L2';
  status: 'PASS' | 'FAIL' | 'SKIP' | 'WARN' | 'WARN-FAIL';
  durationMs: number;
  failures: string[];
  evidence: string;
  cursor: number;
}

// info 报告输入
export interface ReportInput {
  startedAt: string;
  finishedAt: string;
  approveMode: string;
  servePort: number;
  cdpPort: number;
  cases: ReportCase[];
  diagnosis?: Record<string, unknown>;
}

// info 汇总统计
function summarize(cases: ReportCase[]): Record<string, number> {
  const s = { total: cases.length, PASS: 0, FAIL: 0, SKIP: 0, WARN: 0, 'WARN-FAIL': 0 };
  for (const c of cases) s[c.status] = (s[c.status] ?? 0) + 1;
  return s;
}

// info 生成 Markdown 文本
export function renderMarkdown(input: ReportInput): string {
  const s = summarize(input.cases);
  const lines: string[] = [];

  lines.push('# Edge 浏览器内核 E2E 测试报告', '');
  lines.push(`- 起止：${input.startedAt} ~ ${input.finishedAt}`);
  lines.push(`- 审批模式：${input.approveMode}；servePort=${input.servePort}；cdpPort=${input.cdpPort}`);
  lines.push(`- 结果：${s.PASS} PASS / ${s.FAIL} FAIL / ${s.WARN} WARN / ${s['WARN-FAIL']} WARN-FAIL / ${s.SKIP} SKIP`, '');
  lines.push('| 级别 | ID | 用例 | 结果 | 耗时 | 失败原因 |', '| --- | --- | --- | --- | --- | --- |');
  for (const c of input.cases) {
    const reason = c.failures.length ? c.failures.join('; ').replace(/\|/g, '\\|') : '-';
    lines.push(`| ${c.level} | ${c.id} | ${c.name.replace(/\|/g, '\\|')} | ${c.status} | ${c.durationMs}ms | ${reason} |`);
  }
  return lines.join('\n');
}

// info 写入 JSON 与 Markdown 报告，返回报告目录
export function writeReports(input: ReportInput, artifactsDir: string): { jsonPath: string; mdPath: string } {
  const summary = summarize(input.cases);
  const passed = (summary.PASS ?? 0) === input.cases.length;

  const jsonPath = path.join(artifactsDir, 'report.json');
  fs.writeFileSync(jsonPath, `${JSON.stringify({ ...input, summary, passed }, null, 2)}\n`);

  const mdPath = path.join(artifactsDir, 'report.md');
  fs.writeFileSync(mdPath, `${renderMarkdown(input)}\n`);

  return { jsonPath, mdPath };
}
