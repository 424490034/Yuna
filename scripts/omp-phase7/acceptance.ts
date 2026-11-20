import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, printHelp } from './acceptance-args';
import type { AcceptanceArgs } from './acceptance-args';
import { runAcceptanceChecks } from './acceptance-checks';
import type { AcceptanceCheck } from './acceptance-checks';

export { parseArgs, printHelp };
export type { AcceptanceArgs };

/** 验收统计。 */
export interface AcceptanceSummary {
  /** 检查总数。 */
  total: number;
  /** 通过数。 */
  passed: number;
  /** 失败数。 */
  failed: number;
  /** 警告数。 */
  warnings: number;
  /** 跳过数。 */
  skipped: number;
}

/** 验收报告。 */
export interface AcceptanceReport {
  /** 报告版本。 */
  schemaVersion: 1;
  /** 生成时间。 */
  generatedAt: string;
  /** git 信息。 */
  git: { commit: string; branch: string };
  /** 本仓目录名。 */
  rootName: string;
  /** 参考源码信息。 */
  reference: { provided: boolean; rootName: string };
  /** 严格模式。 */
  strict: boolean;
  /** 是否要求域测试。 */
  requireTests: boolean;
  /** 检查结果。 */
  checks: AcceptanceCheck[];
  /** 统计。 */
  summary: AcceptanceSummary;
  /** 是否存在失败项。 */
  ok: boolean;
  /** 退出码。 */
  exitCode: number;
}

/** 验收运行结果。 */
export interface AcceptanceRunResult {
  /** 退出码。 */
  exitCode: number;
  /** 验收报告。 */
  report: AcceptanceReport;
  /** JSON 路径。 */
  outFile: string;
  /** Markdown 路径。 */
  reportFile: string;
}

/** 读取 git 信息。 */
function readGitInfo(root: string): { commit: string; branch: string } {
  try {
    /** 提交。 */
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    /** 分支。 */
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return { commit, branch };
  } catch {
    return { commit: '', branch: '' };
  }
}

/** 写文件并创建父目录。 */
function writeOutput(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

/** 汇总检查状态。 */
function summarize(checks: AcceptanceCheck[]): AcceptanceSummary {
  return {
    total: checks.length,
    passed: checks.filter((check) => check.status === 'pass').length,
    failed: checks.filter((check) => check.status === 'fail').length,
    warnings: checks.filter((check) => check.status === 'warn').length,
    skipped: checks.filter((check) => check.status === 'skip').length,
  };
}

/** 执行验收检查并写出报告。 */
export function runAcceptance(args: AcceptanceArgs): AcceptanceRunResult {
  /** 检查结果。 */
  const checks = runAcceptanceChecks({
    root: args.root,
    requireTests: args.requireTests,
    ...(args.referenceRoot ? { referenceRoot: args.referenceRoot } : {}),
  });
  /** 统计。 */
  const summary = summarize(checks);
  /** 是否存在失败。 */
  const ok = summary.failed === 0;
  /** 严格模式是否被警告阻断。 */
  const strictBlocked = args.strict && summary.warnings > 0;
  /** 退出码。 */
  const exitCode = ok && !strictBlocked ? 0 : 1;
  /** 验收报告。 */
  const report: AcceptanceReport = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    git: readGitInfo(args.root),
    rootName: path.basename(path.resolve(args.root)),
    reference: {
      provided: Boolean(args.referenceRoot),
      rootName: args.referenceRoot ? path.basename(args.referenceRoot) : '',
    },
    strict: args.strict,
    requireTests: args.requireTests,
    checks,
    summary,
    ok,
    exitCode,
  };
  writeOutput(args.outFile, renderJson(report));
  writeOutput(args.reportFile, renderMarkdown(report));
  return { exitCode, report, outFile: args.outFile, reportFile: args.reportFile };
}

/** 输出 JSON 报告。 */
export function renderJson(report: AcceptanceReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** 转义 Markdown 表格单元格。 */
function escapeCell(value: string): string {
  return value.split('|').join('\\|').split('\n').join(' ');
}

/** 检查状态中文标签。 */
const STATUS_LABEL: Record<AcceptanceCheck['status'], string> = {
  pass: '通过',
  fail: '失败',
  warn: '警告',
  skip: '跳过',
};

/** 输出 Markdown 摘要。 */
export function renderMarkdown(report: AcceptanceReport): string {
  /** 报告行。 */
  const lines: string[] = [
    '# 七期 WS-79 验收报告',
    '',
    `- 生成时间：${report.generatedAt}`,
    `- 分支：${report.git.branch}`,
    `- 提交：${report.git.commit}`,
    `- 严格模式：${report.strict ? '是' : '否'}`,
    `- 域测试：${report.requireTests ? '已要求' : '未要求'}`,
    `- 外部源码：${report.reference.provided ? report.reference.rootName : '未提供'}`,
    '',
    '## 结论',
    '',
    `- 结果：${report.exitCode === 0 ? '通过' : '未通过'}`,
    `- 检查：${report.summary.total} 项；通过 ${report.summary.passed}；失败 ${report.summary.failed}；警告 ${report.summary.warnings}；跳过 ${report.summary.skipped}`,
    '',
    '## 检查明细',
    '',
    '| 检查 | 状态 | 明细 |',
    '|---|---|---|',
  ];
  for (const check of report.checks) {
    lines.push(
      `| ${escapeCell(check.title)} | ${STATUS_LABEL[check.status]} | ${escapeCell(check.details.join('; ') || '无')} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** CLI 主入口。 */
export async function main(argv: string[]): Promise<number> {
  try {
    /** 解析后的参数。 */
    const args = parseArgs(argv);
    if (args.help) {
      printHelp();
      return 0;
    }
    /** 验收结果。 */
    const result = runAcceptance(args);
    console.log(`acceptance=${result.outFile}`);
    console.log(`report=${result.reportFile}`);
    console.log(`failed=${result.report.summary.failed}`);
    console.log(`warnings=${result.report.summary.warnings}`);
    return result.exitCode;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}
