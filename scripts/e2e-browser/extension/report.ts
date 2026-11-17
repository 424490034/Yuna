// info 扩展 E2E 报告：JSON + Markdown 双格式落盘，沿用现有 e2e-browser 报告风格
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ScenarioResult } from './types';

// info 报告输入
export interface ExtensionReportInput {
  // info 开始时间
  startedAt: string;
  // info 结束时间
  finishedAt: string;
  // info nodeServer 端口
  servePort: number;
  // info CDP 端口
  cdpPort: number;
  // info 参与浏览器
  browsers: string[];
  // info 原始下载目录
  originalDownloadDir?: string;
  // info 临时下载目录
  downloadDir: string;
  // info 场景结果
  results: ScenarioResult[];
  // info 额外说明
  notes: string[];
}

// info 汇总统计
function summarize(
  results: ScenarioResult[],
): Record<string, number> {
  const summary: Record<string, number> = {
    total: results.length,
    PASS: 0,
    FAIL: 0,
    SKIP: 0,
  };
  for (const item of results) {
    summary[item.status] = (summary[item.status] ?? 0) + 1;
  }
  return summary;
}

/**
 * 渲染 Markdown 报告
 * @param input 报告输入
 * @returns Markdown 文本
 */
export function renderMarkdown(input: ExtensionReportInput): string {
  const summary = summarize(input.results);
  const lines: string[] = [];
  lines.push('# 浏览器扩展真实 E2E 报告', '');
  lines.push(`- 起止：${input.startedAt} ~ ${input.finishedAt}`);
  lines.push(
    `- 浏览器：${input.browsers.join(', ') || '无'}；servePort=${input.servePort}；cdpPort=${input.cdpPort}`,
  );
  lines.push(
    `- 结果：${summary.PASS} PASS / ${summary.FAIL} FAIL / ${summary.SKIP} SKIP`,
  );
  lines.push(`- 下载目录：${input.downloadDir}`);
  if (input.originalDownloadDir) {
    lines.push(`- 原始下载目录：${input.originalDownloadDir}`);
  }
  if (input.notes.length > 0) {
    lines.push('', '## 说明', '');
    for (const note of input.notes) {
      lines.push(`- ${note}`);
    }
  }
  lines.push(
    '',
    '| 浏览器 | ID | 用例 | 结果 | 耗时 | 失败原因 |',
    '| --- | --- | --- | --- | --- | --- |',
  );
  for (const item of input.results) {
    const reason = item.failures.length
      ? item.failures.join('; ').replace(/\|/g, '\\|')
      : '-';
    lines.push(
      `| ${item.browser} | ${item.id} | ${item.name.replace(/\|/g, '\\|')} | ${item.status} | ${item.durationMs}ms | ${reason} |`,
    );
  }
  if (input.results.some((item) => item.evidence.length > 0)) {
    lines.push('', '## 证据', '');
    for (const item of input.results) {
      if (item.evidence.length === 0) {
        continue;
      }
      lines.push(`### ${item.browser} / ${item.id}`, '');
      for (const evidence of item.evidence) {
        lines.push(`- ${evidence}`);
      }
      lines.push('');
    }
  }
  return lines.join('\n');
}

/**
 * 写入 JSON 与 Markdown 报告
 * @param input 报告输入
 * @param artifactsDir 产物目录
 * @returns 报告路径
 */
export function writeExtensionReports(
  input: ExtensionReportInput,
  artifactsDir: string,
): { jsonPath: string; mdPath: string } {
  const summary = summarize(input.results);
  const passed = summary.FAIL === 0;
  const jsonPath = path.join(artifactsDir, 'report.json');
  const mdPath = path.join(artifactsDir, 'report.md');
  fs.writeFileSync(
    jsonPath,
    `${JSON.stringify({ ...input, summary, passed }, null, 2)}\n`,
  );
  fs.writeFileSync(mdPath, `${renderMarkdown(input)}\n`);
  return { jsonPath, mdPath };
}
