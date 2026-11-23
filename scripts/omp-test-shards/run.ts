/** 全量测试分片与基线报告 CLI 入口。 */
import path from 'node:path';
import { parseArgs, printHelp } from './cli';
import { toPosix } from './discover';
import { runPipelineAsync } from './pipeline';

/** 执行完整流程。 */
async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  const rootDir = process.cwd();
  const result = await runPipelineAsync({
    rootDir,
    mode: options.mode,
    shardCount: options.shardCount,
    outDir: options.outDir,
    dryRun: options.dryRun,
    runInBand: options.runInBand,
    jobs: options.jobs,
    chunkTimeoutMs: options.chunkTimeoutMs,
    ...(options.match ? { match: options.match } : {}),
    ...(options.maxFiles ? { maxFiles: options.maxFiles } : {}),
    ...(options.durations ? { durationsFile: options.durations } : {}),
  });
  const { report, jsonPath, markdownPath } = result;
  const { summary } = report;

  console.log(`基线报告：${toPosix(path.relative(rootDir, jsonPath))}`);
  console.log(`Markdown：${toPosix(path.relative(rootDir, markdownPath))}`);
  console.log(
    `分片 ${summary.shardCount}，文件 ${summary.fileCount}，用例 ${summary.totalTests}，` +
      `通过 ${summary.passed}，失败 ${summary.failed}，跳过 ${summary.pending}`,
  );
  console.log(
    `失败归类：环境 ${summary.byCategory.environment}，转译 ${summary.byCategory.transpile}，` +
      `真实失败 ${summary.byCategory['true-failure']}`,
  );
  if (report.shards.some((shard) => shard.status === 'error')) {
    process.exitCode = 1;
  }
  if (options.failOn.some((category) => summary.byCategory[category] > 0)) {
    process.exitCode = 1;
  }
}

/** 捕获顶层异常。 */
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
