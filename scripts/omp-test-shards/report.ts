/** 基线报告构建与 JSON/Markdown 渲染。 */
import type {
  BaselineReport,
  BaselineSummary,
  FailureCategory,
  FailureRecord,
  ShardMode,
  ShardReport,
} from './types';

/** Markdown 单元格最大长度。 */
const MAX_CELL_LENGTH = 160;

/** 归类中文名称。 */
const CATEGORY_LABELS: Record<FailureCategory, string> = {
  environment: '环境失败',
  transpile: '转译失败',
  'true-failure': '真实失败',
};

/** 归类顺序。 */
const CATEGORY_ORDER: FailureCategory[] = ['environment', 'transpile', 'true-failure'];

/** 报告构建输入。 */
export interface BuildReportInput {
  /** 生成时间。 */
  generatedAt: string;
  /** git 信息。 */
  git: { commit: string; branch: string };
  /** 分片模式。 */
  mode: ShardMode;
  /** 分片结果。 */
  shards: ShardReport[];
  /** 失败记录。 */
  failures: FailureRecord[];
}

/** 转义 Markdown 表格单元格。 */
function escapeCell(value: string): string {
  const compact = value.replace(/\s+/g, ' ').trim();
  const clipped =
    compact.length > MAX_CELL_LENGTH ? `${compact.slice(0, MAX_CELL_LENGTH)}…` : compact;
  return clipped.split('|').join('\\|');
}

/** 汇总分片数据。 */
function summarize(shards: ShardReport[], failures: FailureRecord[]): BaselineSummary {
  const byCategory: Record<FailureCategory, number> = {
    environment: 0,
    transpile: 0,
    'true-failure': 0,
  };
  for (const failure of failures) {
    byCategory[failure.category] += 1;
  }
  return {
    shardCount: shards.length,
    fileCount: shards.reduce((sum, shard) => sum + shard.files.length, 0),
    totalTests: shards.reduce((sum, shard) => sum + shard.numTotalTests, 0),
    passed: shards.reduce((sum, shard) => sum + shard.numPassedTests, 0),
    failed: shards.reduce((sum, shard) => sum + shard.numFailedTests, 0),
    pending: shards.reduce((sum, shard) => sum + shard.numPendingTests, 0),
    byCategory,
  };
}

/** 构建基线报告。 */
export function buildReport(input: BuildReportInput): BaselineReport {
  return {
    schemaVersion: 1,
    generatedAt: input.generatedAt,
    git: input.git,
    mode: input.mode,
    summary: summarize(input.shards, input.failures),
    shards: input.shards,
    failures: input.failures,
  };
}

/** 渲染 JSON 报告。 */
export function renderJson(report: BaselineReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** 渲染失败归类小节。 */
function renderFailureSection(
  lines: string[],
  category: FailureCategory,
  failures: FailureRecord[],
): void {
  const matched = failures.filter((failure) => failure.category === category);
  lines.push('', `### ${CATEGORY_LABELS[category]}（${matched.length}）`, '');
  if (matched.length === 0) {
    lines.push('无');
    return;
  }
  lines.push('| 分片 | 文件 | 用例 | 原因 | 信息 |');
  lines.push('|---|---|---|---|---|');
  for (const failure of matched) {
    lines.push(
      `| ${failure.shardId} | ${escapeCell(failure.file)} | ${escapeCell(failure.testName)} | ${escapeCell(failure.reason)} | ${escapeCell(failure.message)} |`,
    );
  }
}

/** 渲染 Markdown 报告。 */
export function renderMarkdown(report: BaselineReport): string {
  const { summary } = report;
  const lines: string[] = [
    '# 全量测试分片基线报告',
    '',
    `- 生成时间：${report.generatedAt}`,
    `- 分支：${report.git.branch}`,
    `- 提交：${report.git.commit}`,
    `- 分片模式：${report.mode}`,
    '',
    '## 1. 汇总',
    '',
    '| 指标 | 数量 |',
    '|---|---|',
    `| 分片数 | ${summary.shardCount} |`,
    `| 测试文件 | ${summary.fileCount} |`,
    `| 用例总数 | ${summary.totalTests} |`,
    `| 通过 | ${summary.passed} |`,
    `| 失败 | ${summary.failed} |`,
    `| 跳过 | ${summary.pending} |`,
    '',
    '失败归类：',
  ];
  for (const category of CATEGORY_ORDER) {
    lines.push(`- ${CATEGORY_LABELS[category]}：${summary.byCategory[category]}`);
  }
  lines.push('', '## 2. 分片明细', '');
  lines.push('| 分片 | 模式 | 文件 | 用例 | 通过 | 失败 | 跳过 | 耗时(ms) | 状态 |');
  lines.push('|---|---|---|---|---|---|---|---|---|');
  for (const shard of report.shards) {
    lines.push(
      `| ${shard.id} | ${shard.mode} | ${shard.files.length} | ${shard.numTotalTests} | ${shard.numPassedTests} | ${shard.numFailedTests} | ${shard.numPendingTests} | ${shard.durationMs} | ${shard.status} |`,
    );
  }
  lines.push('', '## 3. 失败归类');
  for (const category of CATEGORY_ORDER) {
    renderFailureSection(lines, category, report.failures);
  }
  return `${lines.join('\n')}\n`;
}
