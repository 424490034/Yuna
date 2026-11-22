/** 分片执行器：按文件块调用本地 Jest 并收集 JSON 输出。 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ShardPlan } from './types';

/** 单次 Jest 调用携带的最大文件数，避免命令行超长。 */
export const MAX_FILES_PER_INVOCATION = 80;

/** 单次 Jest 调用默认超时时间（毫秒）。 */
export const DEFAULT_CHUNK_TIMEOUT_MS = 15 * 60 * 1000;

/** 单次调用结果。 */
export interface ShardChunkRun {
  /** JSON 输出文件。 */
  outputFile: string;
  /** 进程退出码。 */
  exitCode: number;
  /** 读取到的 JSON 内容，缺失时为空。 */
  raw: string;
  /** 标准错误摘要。 */
  stderr: string;
  /** 是否因超时终止。 */
  timedOut: boolean;
}

/** 分片执行输入。 */
export interface RunShardInput {
  /** 仓库根目录。 */
  rootDir: string;
  /** 分片计划。 */
  plan: ShardPlan;
  /** Jest JSON 输出目录。 */
  outputDir: string;
  /** 是否串行执行。 */
  runInBand?: boolean;
  /** 单次调用文件上限。 */
  chunkSize?: number;
  /** 单次调用超时时间（毫秒）。 */
  timeoutMs?: number;
}

/** 按固定大小切分数组。 */
function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/** 执行单个分片，必要时拆分为多次 Jest 调用。 */
export function runShard(input: RunShardInput): ShardChunkRun[] {
  const { rootDir, plan, outputDir } = input;
  const jestBin = path.join(rootDir, 'node_modules', 'jest', 'bin', 'jest.js');
  if (!fs.existsSync(jestBin)) {
    throw new Error(`未找到本地 Jest：${jestBin}`);
  }
  fs.mkdirSync(outputDir, { recursive: true });
  const chunkSize = Math.max(1, input.chunkSize ?? MAX_FILES_PER_INVOCATION);
  const fileChunks = chunk(
    plan.files.map((file) => file.path),
    chunkSize,
  );
  const runs: ShardChunkRun[] = [];
  fileChunks.forEach((files, index) => {
    const outputFile = path.join(outputDir, `shard-${plan.id}-${index}.json`);
    fs.rmSync(outputFile, { force: true });
    const args = [
      jestBin,
      '--runTestsByPath',
      ...files,
      '--json',
      `--outputFile=${outputFile}`,
      '--colors=false',
    ];
    if (input.runInBand) {
      args.push('--runInBand');
    }
    const result = spawnSync(process.execPath, args, {
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: Math.max(1000, input.timeoutMs ?? DEFAULT_CHUNK_TIMEOUT_MS),
    });
    const raw = fs.existsSync(outputFile)
      ? fs.readFileSync(outputFile, 'utf8')
      : '';
    runs.push({
      outputFile,
      exitCode: result.status ?? 1,
      raw,
      stderr: (result.stderr ?? '').slice(0, 4000),
      timedOut:
        result.error !== undefined &&
        (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT',
    });
  });
  return runs;
}
