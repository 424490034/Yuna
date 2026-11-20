// info 桌面验收报告输出：JSON 明细 + Markdown 摘要
import fs from 'node:fs';
import path from 'node:path';
import type { AcceptanceReport } from './types';

// info 生成 Markdown 摘要
function buildMarkdown(report: AcceptanceReport): string {
  const lines: string[] = [
    '# 下载中心桌面实机验收报告',
    '',
    `- 开始时间: ${report.startedAt}`,
    `- 结束时间: ${report.finishedAt}`,
    `- 运行平台: ${report.host.platform}`,
    `- Node: ${report.host.node}`,
    `- 产物目录: \`${report.artifactsDir}\``,
    '',
  ];
  for (const phase of report.phases) {
    lines.push(`## ${phase.name} — ${phase.status.toUpperCase()}`);
    if (phase.error) {
      lines.push('', '```', phase.error, '```');
    }
    lines.push('', '| 检查项 | 结果 | 说明 |', '| --- | --- | --- |');
    for (const check of phase.checks) {
      const detail = String(check.detail ?? '')
        .replace(/\|/g, '\\|')
        .replace(/\n/g, ' ');
      lines.push(`| ${check.name} | ${check.passed ? 'PASS' : 'FAIL'} | ${detail} |`);
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

// info 写入报告文件并返回路径
export function writeReport(report: AcceptanceReport): {
  jsonPath: string;
  markdownPath: string;
} {
  fs.mkdirSync(report.artifactsDir, { recursive: true });
  const jsonPath = path.join(report.artifactsDir, 'report.json');
  const markdownPath = path.join(report.artifactsDir, 'report.md');
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(markdownPath, buildMarkdown(report));
  return { jsonPath, markdownPath };
}
