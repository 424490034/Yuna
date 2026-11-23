/** 全量测试分片报告流水线。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runWithConcurrency } from './concurrency';
import { discoverTestFiles } from './discover';
import {
  buildPlannedShard,
  executeShard,
  executeShardAsync,
  readGitInfo,
} from './execute';
import { buildReport, renderJson, renderMarkdown } from './report';
import { createShardPlan, extractDurations } from './shard';
import type {
  BaselineReport,
  FailureRecord,
  ShardMode,
  ShardPlan,
  ShardReport,
} from './types';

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
  /** 并行分片数（缺省 1 = 串行安全回退；runInBand 时强制为 1）。 */
  jobs?: number;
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

/** 分片准备结果。 */
interface PreparedPipeline {
  /** 分片计划。 */
  plans: ShardPlan[];
  /** 报告输出目录。 */
  outDir: string;
  /** Jest JSON 输出目录。 */
  jestDir: string;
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

/** 发现文件并生成分片计划，清理上次 Jest 输出目录。 */
function preparePipeline(options: RunPipelineOptions): PreparedPipeline {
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
  return { plans, outDir, jestDir };
}

/** 从分片报告与失败记录生成并写入 JSON/Markdown 报告。 */
function writeReports(
  options: RunPipelineOptions,
  prepared: PreparedPipeline,
  shards: ShardReport[],
  failures: FailureRecord[],
): RunPipelineResult {
  const report = buildReport({
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    git: options.git ?? readGitInfo(),
    mode: options.mode,
    shards,
    failures,
  });
  fs.mkdirSync(prepared.outDir, { recursive: true });
  const jsonPath = path.join(prepared.outDir, 'report.json');
  const markdownPath = path.join(prepared.outDir, 'report.md');
  fs.writeFileSync(jsonPath, renderJson(report), 'utf8');
  fs.writeFileSync(markdownPath, renderMarkdown(report), 'utf8');
  return { report, jsonPath, markdownPath };
}

/** 执行发现、分片、执行并写入 JSON/Markdown 报告（串行安全路径）。 */
export function runPipeline(options: RunPipelineOptions): RunPipelineResult {
  const prepared = preparePipeline(options);
  const shards: ShardReport[] = [];
  const allFailures: FailureRecord[] = [];
  for (const plan of prepared.plans) {
    if (options.dryRun) {
      shards.push(buildPlannedShard(plan));
      continue;
    }
    const executed = executeShard(plan, options.rootDir, prepared.jestDir, {
      runInBand: options.runInBand,
      chunkTimeoutMs: options.chunkTimeoutMs,
    });
    shards.push(executed.report);
    allFailures.push(...executed.failures);
  }
  return writeReports(options, prepared, shards, allFailures);
}

/**
 * 并行执行分片流水线：jobs > 1 时按并发上限同时跑多个分片；
 * 任一条件不满足并行（dryRun / runInBand / jobs<=1）自动回退串行语义。
 */
export async function runPipelineAsync(
  options: RunPipelineOptions,
): Promise<RunPipelineResult> {
  const prepared = preparePipeline(options);
  const requestedJobs = Math.floor(options.jobs ?? 1);
  // info 并发上限同时受 CPU 核数约束，避免高 jobs 压垮开发机
  const cpuLimit = os.availableParallelism?.() ?? os.cpus().length;
  const jobs =
    options.runInBand || !Number.isFinite(requestedJobs) || requestedJobs <= 1
      ? 1
      : Math.min(prepared.plans.length, requestedJobs, Math.max(1, cpuLimit));
  if (options.dryRun) {
    return writeReports(
      options,
      prepared,
      prepared.plans.map(buildPlannedShard),
      [],
    );
  }
  if (jobs <= 1) {
    const shards: ShardReport[] = [];
    const allFailures: FailureRecord[] = [];
    for (const plan of prepared.plans) {
      const executed = executeShard(plan, options.rootDir, prepared.jestDir, {
        runInBand: options.runInBand,
        chunkTimeoutMs: options.chunkTimeoutMs,
      });
      shards.push(executed.report);
      allFailures.push(...executed.failures);
    }
    return writeReports(options, prepared, shards, allFailures);
  }
  // info 并行分片时按总 CPU 预算切分每个 Jest 进程的 worker，避免 N×CPU 过订阅
  const maxWorkersPerShard = Math.max(1, Math.floor(cpuLimit / jobs));
  const outcomes = await runWithConcurrency(
    prepared.plans,
    { limit: jobs },
    (plan) =>
      executeShardAsync(plan, options.rootDir, prepared.jestDir, {
        runInBand: options.runInBand,
        chunkTimeoutMs: options.chunkTimeoutMs,
        maxWorkers: maxWorkersPerShard,
      }),
  );
  // 并发完成顺序不影响报告：按计划顺序展开
  const shards = outcomes.map((outcome) => outcome.report);
  const allFailures = outcomes.flatMap((outcome) => outcome.failures);
  return writeReports(options, prepared, shards, allFailures);
}
