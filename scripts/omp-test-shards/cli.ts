/** 命令行参数解析。 */
import path from 'node:path';
import { DEFAULT_CHUNK_TIMEOUT_MS } from './executor';
import type { FailureCategory, ShardMode } from './types';

/** 命令行选项。 */
export interface CliOptions {
  /** 分片模式。 */
  mode: ShardMode;
  /** 分片数量。 */
  shardCount: number;
  /** 路径过滤关键字。 */
  match?: string;
  /** 输出目录。 */
  outDir: string;
  /** 历史耗时文件。 */
  durations?: string;
  /** 仅生成计划。 */
  dryRun: boolean;
  /** 串行执行。 */
  runInBand: boolean;
  /** 并行分片数（1 = 串行）。 */
  jobs: number;
  /** 单次 Jest 调用超时（毫秒）。 */
  chunkTimeoutMs: number;
  /** 最大文件数。 */
  maxFiles?: number;
  /** 命中时返回非零的归类。 */
  failOn: FailureCategory[];
  /** 显示帮助。 */
  help: boolean;
}

/** 合法分片模式。 */
const MODES: ShardMode[] = ['directory', 'count', 'time'];

/** 合法失败归类。 */
const CATEGORIES: FailureCategory[] = ['environment', 'transpile', 'true-failure'];

/** 打印帮助。 */
export function printHelp(): void {
  console.log(
    [
      '全量测试分片与基线报告',
      '',
      '用法：tsx scripts/omp-test-shards/run.ts [选项]',
      '',
      '  --mode <directory|count|time>  分片模式，默认 directory',
      '  --shards <n>                  分片数量，默认 4',
      '  --match <text>                仅收集路径含该文本的测试',
      '  --out-dir <dir>               报告输出目录，默认 node_modules/.cache/omp-test-shards',
      '  --durations <report.json>     time 模式的历史报告',
      '  --max-files <n>               限制收集文件数',
      '  --dry-run                     仅输出分片计划，不执行测试',
      '  --run-in-band                 每个 Jest 调用串行执行',
      '  --jobs <n>                    并行分片数，默认 1（run-in-band 时强制 1）',
      '  --chunk-timeout <ms>          单次 Jest 调用超时，默认 900000',
      '  --fail-on <category,...>      命中环境/转译/真实失败时返回非零',
      '  --help                        显示帮助',
    ].join('\n'),
  );
}

/** 读取参数值。 */
function readValue(argv: string[], index: number, name: string): string {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`参数 ${name} 缺少取值`);
  }
  return value;
}

/** 解析正整数参数。 */
function readInteger(argv: string[], index: number, name: string): number {
  const value = Number(readValue(argv, index, name));
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} 必须是正整数`);
  }
  return value;
}

/** 解析命令行参数。 */
export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    mode: 'directory',
    shardCount: 4,
    outDir: path.join('node_modules', '.cache', 'omp-test-shards'),
    dryRun: false,
    runInBand: false,
    jobs: 1,
    chunkTimeoutMs: DEFAULT_CHUNK_TIMEOUT_MS,
    failOn: [],
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--run-in-band') {
      options.runInBand = true;
    } else if (arg === '--jobs') {
      options.jobs = readInteger(argv, index, '--jobs');
      index += 1;
    } else if (arg === '--chunk-timeout') {
      const value = readInteger(argv, index, '--chunk-timeout');
      if (value < 1000) {
        throw new Error('--chunk-timeout 必须不小于 1000 毫秒');
      }
      options.chunkTimeoutMs = value;
      index += 1;
    } else if (arg === '--mode') {
      const value = readValue(argv, index, '--mode');
      if (!MODES.includes(value as ShardMode)) {
        throw new Error(`未知分片模式：${value}`);
      }
      options.mode = value as ShardMode;
      index += 1;
    } else if (arg === '--shards') {
      options.shardCount = readInteger(argv, index, '--shards');
      index += 1;
    } else if (arg === '--match') {
      options.match = readValue(argv, index, '--match');
      index += 1;
    } else if (arg === '--out-dir') {
      options.outDir = readValue(argv, index, '--out-dir');
      index += 1;
    } else if (arg === '--durations') {
      options.durations = readValue(argv, index, '--durations');
      index += 1;
    } else if (arg === '--max-files') {
      options.maxFiles = readInteger(argv, index, '--max-files');
      index += 1;
    } else if (arg === '--fail-on') {
      const parsed = readValue(argv, index, '--fail-on')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      for (const category of parsed) {
        if (!CATEGORIES.includes(category as FailureCategory)) {
          throw new Error(`未知失败归类：${category}`);
        }
      }
      options.failOn = parsed as FailureCategory[];
      index += 1;
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return options;
}
