/** 全量测试分片报告流水线。 */
import fs from 'node:fs';
import path from 'node:path';
import { discoverTestFiles } from './discover';
import { buildPlannedShard, executeShard, readGitInfo } from './execute';
import { buildReport, renderJson, renderMarkdown } from './report';
import { createShardPlan, extractDurations } from './shard';
import type { BaselineReport, FailureRecord, ShardMode, ShardReport } from './types';

/** 流水线选项。 */
export interface RunPipelineOptions {
  /** 仓库根目录。 */
  rootDir: string;
  /** 分片模式。 */
  mode: ShardMode;
  /** 分片数量。 */
  shardCount: number;
  /** 报告输出目录。 */
  outDir: string;
  /** 仅生成计划。 */
  dryRun: boolean;
  /** 串行执行。 */
  runInBand: boolean;
  /** 单次 Jest 调用超时（毫秒）。 */
  chunkTimeoutMs: number;
  /** 路径过滤关键字。 */
  match?: string;
  /** 最大文件数。 */
  maxFiles?: number;
  /** 历史耗时报告文件。 */
  durationsFile?: string;
  /** 固定生成时间，测试可注入。 */
  generatedAt?: string;
  /** 固定 git 信息，测试可注入。 */
  git?: { commit: string; branch: string };
}

/** 流水线结果。 */
export interface RunPipelineResult {
  /** 基线报告。 */
  report: BaselineReport;
  /** JSON 报告路径。 */
  jsonPath: string;
  /** Markdown 报告路径。 */
  markdownPath: string;
}

/** 读取时间模式的历史耗时映射。 */
function readDurations(
  rootDir: string,
  durationsFile: string | undefined,
): Record<string, number> {
  if (!durationsFile) {
    throw new Error('time 模式需要 --durations <历史报告.json>');
  }
  const raw = fs.readFileSync(path.resolve(rootDir, durationsFile), 'utf8');
  const durations = extractDurations(JSON.parse(raw) as unknown);
  if (Object.keys(durations).length === 0) {
    throw new Error('历史报告中没有可用耗时数据');
  }
  return durations;
}

/** 执行发现、分片、执行并写入 JSON/Markdown 报告。 */
export function runPipeline(options: RunPipelineOptions): RunPipelineResult {
  const files = discoverTestFiles({
    rootDir: options.rootDir,
    ...(options.match ? { match: options.match } : {}),
    ...(options.maxFiles ? { maxFiles: options.maxFiles } : {}),
  });
  if (files.length === 0) {
    throw new Error('未发现测试文件');
  }
  const durationByPath =
    options.mode === 'time'
      ? readDurations(options.rootDir, options.durationsFile)
      : undefined;
  const plans = createShardPlan({
    files,
    mode: options.mode,
    shardCount: options.shardCount,
    ...(durationByPath ? { durationByPath } : {}),
  });
  const outDir = path.resolve(options.rootDir, options.outDir);
  const jestDir = path.join(outDir, 'jest');
  // 清理上次输出，保证重复执行不读取陈旧 JSON
  if (!options.dryRun) {
    fs.rmSync(jestDir, { recursive: true, force: true });
  }
  const shards: ShardReport[] = [];
  const allFailures: FailureRecord[] = [];
  for (const plan of plans) {
    if (options.dryRun) {
      shards.push(buildPlannedShard(plan));
      continue;
    }
    const executed = executeShard(plan, options.rootDir, jestDir, {
      runInBand: options.runInBand,
      chunkTimeoutMs: options.chunkTimeoutMs,
    });
    shards.push(executed.report);
    allFailures.push(...executed.failures);
  }

  const report = buildReport({
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    git: options.git ?? readGitInfo(),
    mode: options.mode,
    shards,
    failures: allFailures,
  });
  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, 'report.json');
  const markdownPath = path.join(outDir, 'report.md');
  fs.writeFileSync(jsonPath, renderJson(report), 'utf8');
  fs.writeFileSync(markdownPath, renderMarkdown(report), 'utf8');
  return { report, jsonPath, markdownPath };
}
