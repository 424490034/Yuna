/**
 * gitParseWorkerClient — Git 状态解析 worker 客户端。
 *
 * 设计：
 * - 大输出（默认 ≥160k 字符）才切到独立线程，避免小仓库承受线程启动开销；
 * - 入口产物缺失或线程启动失败时回退同进程解析，保证功能可用；
 * - 首次线程失败后标记不可用，避免反复拉起崩溃线程。
 */

import { existsSync } from 'node:fs';
import path from 'node:path';

import { parseGitStatusAggregateZ, type GitStatusAggregateResult } from './gitStatusZCore';
import {
  GIT_PARSE_WORKER_ENTRY_FILE,
  type GitParseWorkerData,
  type GitParseWorkerMessage,
} from './gitParseWorkerProtocol';

/** 触发线程解析的最小输出字符数（低于阈值同进程解析更快） */
const WORKER_THRESHOLD_CHARS = 160_000;

/** 测试注入的 worker 入口路径（null 恢复默认产物解析） */
let workerEntryOverride: string | null = null;

/** worker 是否已判定不可用（首次失败后回退同进程） */
let workerUnavailable = false;

/**
 * 解析 worker 入口产物（主进程 bundle 同目录或上一级）。
 * @returns 入口路径；不存在时返回 null
 */
export function resolveGitParseWorkerEntryPath(): string | null {
  // info 测试注入优先：直接使用指定入口（存在即用）
  if (workerEntryOverride && existsSync(workerEntryOverride)) {
    return workerEntryOverride;
  }
  const direct = path.join(__dirname, GIT_PARSE_WORKER_ENTRY_FILE);
  if (existsSync(direct)) {
    return direct;
  }
  const parent = path.join(__dirname, '..', GIT_PARSE_WORKER_ENTRY_FILE);
  return existsSync(parent) ? parent : null;
}

/** 线程内解析（动态引入 node:worker_threads，避免非主进程环境加载线程依赖） */
async function runOnWorker(entry: string, data: GitParseWorkerData): Promise<GitStatusAggregateResult> {
  const { Worker } = await import('node:worker_threads');
  return new Promise<GitStatusAggregateResult>((resolve, reject) => {
    const worker = new Worker(entry, { workerData: data });
    /** 是否已结算 */
    let settled = false;
    /** 结算并终止线程 */
    const settle = (fn: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      void worker.terminate().catch(() => undefined);
      fn();
    };
    worker.once('message', (message: GitParseWorkerMessage) => {
      if (message.ok) {
        settle(() => resolve(message.result));
        return;
      }
      settle(() => reject(new Error(message.error)));
    });
    worker.once('error', (error) => settle(() => reject(error)));
    worker.once('exit', (code) => {
      if (!settled) {
        settle(() => reject(new Error(`git parse worker 退出，code=${code}`)));
      }
    });
  });
}

/**
 * 解析 `git status --branch -z` 输出：大输出走 worker，小输出/线程不可用回退同进程。
 * @param data 原始输出与路径映射视角
 * @returns 聚合解析结果（分支摘要 + 分区）
 */
export async function parseGitStatusOffMain(
  data: GitParseWorkerData,
): Promise<GitStatusAggregateResult> {
  /** 同进程解析回退 */
  const inline = (): GitStatusAggregateResult =>
    parseGitStatusAggregateZ(data.stdout, data.root, data.topLevel);
  if (data.stdout.length < WORKER_THRESHOLD_CHARS || workerUnavailable) {
    return inline();
  }
  const entry = resolveGitParseWorkerEntryPath();
  if (!entry) {
    return inline();
  }
  try {
    return await runOnWorker(entry, data);
  } catch {
    // info 线程失败（产物损坏/模块缺失）后永久回退同进程，避免反复拉起崩溃线程
    workerUnavailable = true;
    return inline();
  }
}

/** 测试注入 worker 入口（null 恢复默认产物解析） */
export function overrideGitParseWorkerEntryForTest(entry: string | null): void {
  workerEntryOverride = entry;
  workerUnavailable = false;
}
