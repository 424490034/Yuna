/** 分片执行器：按文件块调用本地 Jest 并收集 JSON 输出。 */
import { spawn, spawnSync } from 'node:child_process';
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
  /** 单个 Jest 进程的 worker 上限（并行分片时限制总并发）。 */
  maxWorkers?: number;
}

/** 按固定大小切分数组。 */
function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/** 构造单次 Jest 调用参数。 */
function buildJestArgs(
  jestBin: string,
  files: readonly string[],
  outputFile: string,
  runInBand: boolean,
  maxWorkers?: number,
): string[] {
  const args = [
    jestBin,
    '--runTestsByPath',
    ...files,
    '--json',
    `--outputFile=${outputFile}`,
    '--colors=false',
  ];
  if (runInBand) {
    args.push('--runInBand');
  } else if (maxWorkers !== undefined) {
    args.push(`--maxWorkers=${Math.max(1, Math.floor(maxWorkers))}`);
  }
  return args;
}

/** 解析本地 Jest 入口并检查存在。 */
function resolveJestBin(rootDir: string): string {
  const jestBin = path.join(rootDir, 'node_modules', 'jest', 'bin', 'jest.js');
  if (!fs.existsSync(jestBin)) {
    throw new Error(`未找到本地 Jest：${jestBin}`);
  }
  return jestBin;
}

/** 读取 Jest JSON 输出（缺失时为空串）。 */
function readOutput(outputFile: string): string {
  return fs.existsSync(outputFile) ? fs.readFileSync(outputFile, 'utf8') : '';
}

/** 执行单个分片，必要时拆分为多次 Jest 调用。 */
export function runShard(input: RunShardInput): ShardChunkRun[] {
  const { rootDir, plan, outputDir } = input;
  const jestBin = resolveJestBin(rootDir);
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
    const args = buildJestArgs(
      jestBin,
      files,
      outputFile,
      input.runInBand ?? false,
      input.maxWorkers,
    );
    const result = spawnSync(process.execPath, args, {
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: Math.max(1000, input.timeoutMs ?? DEFAULT_CHUNK_TIMEOUT_MS),
    });
    runs.push({
      outputFile,
      exitCode: result.status ?? 1,
      raw: readOutput(outputFile),
      stderr: (result.stderr ?? '').slice(0, 4000),
      timedOut:
        result.error !== undefined &&
        (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT',
    });
  });
  return runs;
}

/**
 * 异步执行单个分片（分片之间可并行；分片内部块仍顺序执行）。
 * @param input 分片执行输入
 * @returns 各次 Jest 调用结果
 */
export async function runShardAsync(input: RunShardInput): Promise<ShardChunkRun[]> {
  const { rootDir, plan, outputDir } = input;
  const jestBin = resolveJestBin(rootDir);
  fs.mkdirSync(outputDir, { recursive: true });
  const chunkSize = Math.max(1, input.chunkSize ?? MAX_FILES_PER_INVOCATION);
  const fileChunks = chunk(
    plan.files.map((file) => file.path),
    chunkSize,
  );
  const timeoutMs = Math.max(1000, input.timeoutMs ?? DEFAULT_CHUNK_TIMEOUT_MS);
  const runs: ShardChunkRun[] = [];
  for (const [index, files] of fileChunks.entries()) {
    const outputFile = path.join(outputDir, `shard-${plan.id}-${index}.json`);
    fs.rmSync(outputFile, { force: true });
    const args = buildJestArgs(
      jestBin,
      files,
      outputFile,
      input.runInBand ?? false,
      input.maxWorkers,
    );
    runs.push(await runJestChunk(rootDir, args, outputFile, timeoutMs));
  }
  return runs;
}

/**
 * 异步执行一次 Jest 调用（子进程 stdout 丢弃，结果走 JSON 文件）。
 * @param rootDir 仓库根目录
 * @param args Jest 参数（含 node 执行入口）
 * @param outputFile JSON 输出文件
 * @param timeoutMs 超时毫秒
 * @returns 调用结果
 */
function runJestChunk(
  rootDir: string,
  args: string[],
  outputFile: string,
  timeoutMs: number,
): Promise<ShardChunkRun> {
  return new Promise<ShardChunkRun>((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: rootDir,
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let killGuard: NodeJS.Timeout | undefined;
    const finish = (exitCode: number): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (killGuard) {
        clearTimeout(killGuard);
      }
      resolve({
        outputFile,
        exitCode,
        raw: readOutput(outputFile),
        stderr: stderr.slice(0, 4000),
        timedOut,
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
      // 兜底：子进程异常未关闭时也要结束，避免流水线挂死
      killGuard = setTimeout(() => finish(1), 5000);
      killGuard.unref?.();
    }, timeoutMs);
    timer.unref?.();
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 4000) {
        stderr = (stderr + chunk.toString('utf8')).slice(0, 4000);
      }
    });
    child.once('error', () => finish(1));
    child.once('close', (code: number | null) => finish(code ?? 1));
  });
}
