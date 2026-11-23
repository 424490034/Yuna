/** 全量测试分片与基线报告类型。 */

/** 分片模式：目录、用例数量、历史耗时。 */
export type ShardMode = 'directory' | 'count' | 'time';

/** 失败归类：环境、转译、真实失败。 */
export type FailureCategory = 'environment' | 'transpile' | 'true-failure';

/** 分片执行状态。 */
export type ShardStatus = 'passed' | 'failed' | 'planned' | 'error';

/** 单个测试文件信息。 */
export interface DiscoveredTestFile {
  /** 仓库内相对路径，统一使用正斜杠。 */
  path: string;
  /** 目录分组键。 */
  dirKey: string;
  /** 粗略用例数量。 */
  testCount: number;
  /** 文件字节数。 */
  sizeBytes: number;
}

/** 分片计划中的文件项。 */
export interface ShardPlanFile {
  /** 仓库内相对路径。 */
  path: string;
  /** 用例数量。 */
  testCount: number;
  /** 文件字节数。 */
  sizeBytes: number;
  /** 预估耗时（毫秒）。 */
  estimatedMs: number;
}

/** 分片计划。 */
export interface ShardPlan {
  /** 分片编号，从 0 开始。 */
  id: number;
  /** 分片模式。 */
  mode: ShardMode;
  /** 分配的文件。 */
  files: ShardPlanFile[];
  /** 用例总量。 */
  totalTests: number;
  /** 预估总耗时（毫秒）。 */
  estimatedMs: number;
}

/** 分片报告中的文件项。 */
export interface ShardFileReport {
  /** 仓库内相对路径。 */
  path: string;
  /** 用例数量。 */
  testCount: number;
  /** 预估耗时（毫秒）。 */
  estimatedMs: number;
  /** 实际耗时（毫秒），未执行为 0。 */
  durationMs: number;
  /** 文件执行状态。 */
  status: 'passed' | 'failed' | 'skipped' | 'planned';
}

/** 分片报告。 */
export interface ShardReport {
  /** 分片编号。 */
  id: number;
  /** 分片模式。 */
  mode: ShardMode;
  /** 分片状态。 */
  status: ShardStatus;
  /** 分片耗时（毫秒）。 */
  durationMs: number;
  /** 文件明细。 */
  files: ShardFileReport[];
  /** 用例总量。 */
  numTotalTests: number;
  /** 通过用例数。 */
  numPassedTests: number;
  /** 失败用例数。 */
  numFailedTests: number;
  /** 跳过用例数。 */
  numPendingTests: number;
}

/** 失败记录。 */
export interface FailureRecord {
  /** 所属分片编号。 */
  shardId: number;
  /** 测试文件相对路径。 */
  file: string;
  /** 用例名称，套件级失败为 <suite>。 */
  testName: string;
  /** 失败归类。 */
  category: FailureCategory;
  /** 归类原因标识。 */
  reason: string;
  /** 截断后的失败信息。 */
  message: string;
}

/** 报告汇总。 */
export interface BaselineSummary {
  /** 分片数量。 */
  shardCount: number;
  /** 测试文件数量。 */
  fileCount: number;
  /** 用例总量。 */
  totalTests: number;
  /** 通过用例数。 */
  passed: number;
  /** 失败用例数。 */
  failed: number;
  /** 跳过用例数。 */
  pending: number;
  /** 各归类失败数量。 */
  byCategory: Record<FailureCategory, number>;
}

/** 基线报告。 */
export interface BaselineReport {
  /** 报告结构版本。 */
  schemaVersion: 1;
  /** 生成时间。 */
  generatedAt: string;
  /** git 信息。 */
  git: { commit: string; branch: string };
  /** 分片模式。 */
  mode: ShardMode;
  /** 汇总数据。 */
  summary: BaselineSummary;
  /** 分片明细。 */
  shards: ShardReport[];
  /** 失败明细。 */
  failures: FailureRecord[];
}

/** Jest 断言结果最小结构。 */
export interface JestAssertionResult {
  /** 断言状态。 */
  status: string;
  /** 用例标题。 */
  title: string;
  /** 完整用例名。 */
  fullName: string;
  /** 失败信息。 */
  failureMessages: string[];
}

/** Jest 文件结果最小结构。 */
export interface JestTestResult {
  /** 文件绝对路径。 */
  name: string;
  /** 文件状态。 */
  status: string;
  /** 套件级信息。 */
  message: string;
  /** 开始时间。 */
  startTime?: number;
  /** 结束时间。 */
  endTime?: number;
  /** 断言结果。 */
  assertionResults: JestAssertionResult[];
}

/** Jest JSON 最小结构。 */
export interface JestJsonResult {
  /** 总体是否成功。 */
  success: boolean;
  /** 用例总数。 */
  numTotalTests: number;
  /** 通过数。 */
  numPassedTests: number;
  /** 失败数。 */
  numFailedTests: number;
  /** 跳过数。 */
  numPendingTests: number;
  /** 文件结果。 */
  testResults: JestTestResult[];
}

/** Jest JSON 解析后的分片结果。 */
export interface ParsedJestShard {
  /** 文件结果。 */
  files: Array<{
    path: string;
    testCount: number;
    durationMs: number;
    status: 'passed' | 'failed' | 'skipped';
  }>;
  /** 未归类失败。 */
  failures: Array<{ file: string; testName: string; message: string }>;
  /** 用例总数。 */
  numTotalTests: number;
  /** 通过数。 */
  numPassedTests: number;
  /** 失败数。 */
  numFailedTests: number;
  /** 跳过数。 */
  numPendingTests: number;
}
