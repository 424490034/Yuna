import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, printHelp } from './residual-closure-args';
import type { ResidualClosureArgs } from './residual-closure-args';
import { evaluateResidual, summarizeResiduals } from './residual-closure-status';
import type {
  BuildResidualClosureInput,
  ResidualClosureItem,
  ResidualClosureReport,
  ResidualClosureRunResult,
  ResidualClosureStatus,
} from './residual-closure-types';
import { PHASE7_RESIDUALS, PHASE7_UNITS } from './manifest';

export { parseArgs, printHelp };
export type { ResidualClosureArgs, ResidualClosureReport, ResidualClosureStatus };

/** 状态中文标签。 */
const STATUS_LABEL: Record<ResidualClosureStatus, string> = {
  closed: '已关闭',
  partial: '部分',
  open: '未关闭',
  deferred: '范围暂缓',
};

/** 转义 Markdown 表格单元格。 */
function escapeCell(value: string): string {
  return value.split('|').join('\\|').split('\n').join(' ');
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

/** 构建残余收口证据报告。 */
export function buildResidualClosureReport(input: BuildResidualClosureInput): ResidualClosureReport {
  /** 残余明细。 */
  const items = input.residuals.map((residual) =>
    evaluateResidual({ root: input.root, residual, units: input.units }),
  );
  /** 已登记残余 ID 集合。 */
  const knownIds = new Set(input.residuals.map((residual) => residual.id));
  /** 未登记残余引用。 */
  const unknownResidualIds = [
    ...new Set(
      input.units
        .map((unit) => unit.residualId)
        .filter((id): id is string => typeof id === 'string' && !knownIds.has(id)),
    ),
  ];
  return {
    schemaVersion: 1,
    generatedAt: input.generatedAt,
    git: input.git,
    rootName: input.rootName,
    summary: summarizeResiduals(items),
    items,
    unknownResidualIds,
  };
}

/** 输出 JSON 报告。 */
export function renderResidualClosureJson(report: ResidualClosureReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** 汇总条目证据计数文本。 */
function formatEvidence(item: ResidualClosureItem): string {
  /** 证据总数。 */
  const total = item.units.reduce(
    (sum, unit) =>
      sum + unit.evidenceOk.length + unit.evidenceMissing.length + unit.evidenceEmpty.length,
    0,
  );
  /** 可用证据数。 */
  const usable = item.units.reduce((sum, unit) => sum + unit.evidenceOk.length, 0);
  return `${usable}/${total}`;
}

/** 输出 Markdown 报告。 */
export function renderResidualClosureMarkdown(report: ResidualClosureReport): string {
  /** 报告行。 */
  const lines: string[] = [
    '# 七期残余收口证据报告',
    '',
    '> 离线报告：仅依据 `scripts/omp-phase7/manifest` 与本地证据路径；未获得可核验证据的残余不得视为关闭。',
    '',
    `- 生成时间：${report.generatedAt}`,
    `- 分支：${report.git.branch || 'n/a'}`,
    `- 提交：${report.git.commit || 'n/a'}`,
    `- 本仓：${report.rootName}`,
    '',
    '## 汇总',
    '',
    `- 总数：${report.summary.total}`,
    `- 已关闭：${report.summary.closed}`,
    `- 部分：${report.summary.partial}`,
    `- 未关闭：${report.summary.open}`,
    `- 范围暂缓：${report.summary.deferred}`,
    '',
    '- 状态口径：closed 表示负责单元全部 implemented 且全部证据可用；partial 表示已有可用证据但未满足关闭条件；open 表示无可用证据或未匹配负责单元；deferred 表示 WS-71/WS-76 范围暂缓或类型暂缓。',
    '',
    '## 残余明细',
    '',
    '| ID | 类型 | 负责 | 状态 | 证据可用 | 关闭条件 | 说明 |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const item of report.items) {
    lines.push(
      `| ${escapeCell(item.id)} | ${escapeCell(item.type)} | ${escapeCell(item.owner)} | ${STATUS_LABEL[item.status]} | ${formatEvidence(item)} | ${escapeCell(item.closeCondition)} | ${escapeCell(item.reasons.join('；') || '无')} |`,
    );
  }
  lines.push('', '## 范围暂缓残余', '');
  /** 暂缓条目。 */
  const deferredItems = report.items.filter((item) => item.deferred);
  if (deferredItems.length === 0) {
    lines.push('无');
  } else {
    for (const item of deferredItems) {
      lines.push(`- \`${item.id}\`（${item.owner}）：${item.reasons.join('；') || '范围暂缓'}`);
    }
  }
  if (report.unknownResidualIds.length > 0) {
    lines.push('', '## 未知残余引用', '');
    for (const id of report.unknownResidualIds) {
      lines.push(`- \`${id}\`：单元引用了清单中不存在的残余 ID`);
    }
  }
  return `${lines.join('\n')}\n`;
}

/** 执行残余收口核对并写出报告。 */
export function runResidualClosure(args: ResidualClosureArgs): ResidualClosureRunResult {
  /** 报告。 */
  const report = buildResidualClosureReport({
    root: args.root,
    residuals: PHASE7_RESIDUALS,
    units: PHASE7_UNITS,
    generatedAt: new Date().toISOString(),
    git: readGitInfo(args.root),
    rootName: path.basename(path.resolve(args.root)),
  });
  writeOutput(args.outFile, renderResidualClosureJson(report));
  writeOutput(args.reportFile, renderResidualClosureMarkdown(report));
  return {
    exitCode: report.unknownResidualIds.length > 0 ? 1 : 0,
    report,
    outFile: args.outFile,
    reportFile: args.reportFile,
  };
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
    /** 运行结果。 */
    const result = runResidualClosure(args);
    console.log(`residuals=${result.outFile}`);
    console.log(`report=${result.reportFile}`);
    console.log(`total=${result.report.summary.total}`);
    console.log(`deferred=${result.report.summary.deferred}`);
    return result.exitCode;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}
