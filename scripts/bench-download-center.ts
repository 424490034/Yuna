import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import type { HistoryRecord } from '../src/server/core/history';
import { createHistoryStore } from '../src/server/history/historyStore';
import { DEFAULT_NOTICE_POLICY } from '../src/server/notice/policy';
import {
  printDesktopReport,
  runDesktopBench,
} from './bench-download-center-desktop';

/** 基准参数 */
interface BenchOptions {
  /** 任务数量 */
  tasks: number;
  /** 每任务文件数量 */
  files: number;
  /** 节点数量 */
  peers: number;
  /** 查询轮次 */
  iterations: number;
  /** 是否启用阈值 */
  strict: boolean;
  /** 是否输出 JSON */
  json: boolean;
  /** 查询 p95 阈值 */
  maxP95Ms: number;
  /** 写入耗时阈值 */
  maxWriteMs: number;
  /** 桌面指标 p95 阈值 */
  maxDesktopP95Ms: number;
}

/** 查询耗时统计 */
interface TimingSummary {
  /** 指标名 */
  name: string;
  /** 中位数毫秒 */
  p50: number;
  /** 95 分位毫秒 */
  p95: number;
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
}

/**
 * 解析参数
 * @param argv 参数列表
 * @returns 基准参数
 */
const parseOptions = (argv: string[]): BenchOptions => {
  const options: BenchOptions = {
    tasks: 10000,
    files: 10,
    peers: 1000,
    iterations: 5,
    strict: false,
    json: false,
    maxP95Ms: 250,
    maxWriteMs: 30000,
    maxDesktopP95Ms: 100,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--tasks') {
      options.tasks = Number(argv[++index]);
      continue;
    }
    if (item === '--files') {
      options.files = Number(argv[++index]);
      continue;
    }
    if (item === '--iterations') {
      options.iterations = Number(argv[++index]);
      continue;
    }
    if (item === '--strict') {
      options.strict = true;
      continue;
    }
    if (item === '--json') {
      options.json = true;
      continue;
    }
    if (item === '--max-p95-ms') {
      options.maxP95Ms = Number(argv[++index]);
      continue;
    }
    if (item === '--max-write-ms') {
      options.maxWriteMs = Number(argv[++index]);
      continue;
    }
    if (item === '--peers') {
      options.peers = Number(argv[++index]);
      continue;
    }
    if (item === '--max-desktop-ms') {
      options.maxDesktopP95Ms = Number(argv[++index]);
      continue;
    }
    throw new Error(`未知参数：${item}`);
  }
  if (
    !Number.isSafeInteger(options.tasks) ||
    options.tasks <= 0 ||
    !Number.isSafeInteger(options.files) ||
    options.files < 0 ||
    !Number.isSafeInteger(options.peers) ||
    options.peers < 0 ||
    !Number.isSafeInteger(options.iterations) ||
    options.iterations <= 0 ||
    !Number.isFinite(options.maxP95Ms) ||
    options.maxP95Ms <= 0 ||
    !Number.isFinite(options.maxWriteMs) ||
    options.maxWriteMs <= 0 ||
    !Number.isFinite(options.maxDesktopP95Ms) ||
    options.maxDesktopP95Ms <= 0
  ) {
    throw new Error(
      'tasks/iterations 必须为正整数，files/peers 必须为非负整数',
    );
  }
  return options;
};

/**
 * 生成基准历史记录
 * @param count 任务数量
 * @param files 每任务文件数量
 * @returns 历史记录
 */
const buildRecords = (count: number, files: number): HistoryRecord[] => {
  const now = Date.now();
  const statuses = ['complete', 'error', 'removed'] as const;
  return Array.from({ length: count }, (_unused, index) => {
    const status = statuses[index % statuses.length];
    const completedLength = status === 'complete' ? 1024 * 1024 : 0;
    return {
      recordedAt: now - index * 60 * 1000,
      task: {
        gid: index.toString(16).padStart(16, '0'),
        status,
        name: `benchmark-task-${index}.bin`,
        dir: '/downloads/benchmark',
        totalLength: 1024 * 1024,
        completedLength,
        downloadSpeed: 0,
        uploadSpeed: 0,
        progress: status === 'complete' ? 100 : 0,
        connections: 8,
        isBt: index % 5 === 0,
        errorCode: status === 'error' ? '1' : '',
        errorMessage: status === 'error' ? 'benchmark error' : '',
        files: Array.from({ length: files }, (_file, fileIndex) => ({
          index: fileIndex + 1,
          path: `/downloads/benchmark/task-${index}/part-${fileIndex}.bin`,
          length: 1024,
          completedLength: status === 'complete' ? 1024 : 0,
          selected: true,
          uris: [`https://example.com/task-${index}/part-${fileIndex}.bin`],
        })),
      },
    };
  });
};

/**
 * 计算分位值
 * @param values 样本
 * @param ratio 分位
 * @returns 毫秒
 */
const percentile = (values: number[], ratio: number): number => {
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(sorted.length * ratio) - 1),
  );
  return sorted[index] ?? 0;
};

/**
 * 汇总耗时
 * @param name 指标名
 * @param values 样本
 * @returns 汇总
 */
const summarize = (name: string, values: number[]): TimingSummary => ({
  name,
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
  min: Math.min(...values),
  max: Math.max(...values),
});

/**
 * 轮询执行并计时
 * @param iterations 轮次
 * @param operation 操作
 * @returns 耗时样本
 */
const measure = async (
  iterations: number,
  operation: () => Promise<void>,
): Promise<number[]> => {
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const started = performance.now();
    await operation();
    samples.push(performance.now() - started);
  }
  return samples;
};

/**
 * 执行基准
 * @param options 参数
 * @returns 汇总与内存
 */
const runBench = async (
  options: BenchOptions,
): Promise<{ summaries: TimingSummary[]; rssBytes: number; writeMs: number }> => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'yuna-bench-'));
  const store = createHistoryStore(
    path.join(root, 'server-history.json'),
    50000,
    { policy: { ...DEFAULT_NOTICE_POLICY } },
  );
  try {
    const records = buildRecords(options.tasks, options.files);
    const writeStarted = performance.now();
    await store.write(records);
    const writeMs = performance.now() - writeStarted;
    const now = Date.now();
    const summaries: TimingSummary[] = [];
    summaries.push(
      summarize(
        'history.first-page',
        await measure(options.iterations, async () => {
          await store.listHistory({
            offset: 0,
            limit: 100,
            status: 'all',
            from: null,
            to: null,
          });
        }),
      ),
    );
    summaries.push(
      summarize(
        'history.complete-page',
        await measure(options.iterations, async () => {
          await store.listHistory({
            offset: 0,
            limit: 100,
            status: 'complete',
            from: null,
            to: null,
          });
        }),
      ),
    );
    summaries.push(
      summarize(
        'history.deep-page',
        await measure(options.iterations, async () => {
          await store.listHistory({
            offset: Math.max(0, options.tasks - 200),
            limit: 100,
            status: 'all',
            from: null,
            to: null,
          });
        }),
      ),
    );
    summaries.push(
      summarize(
        'history.range',
        await measure(options.iterations, async () => {
          await store.listHistory({
            offset: 0,
            limit: 100,
            status: 'all',
            from: now - 7 * 24 * 60 * 60 * 1000,
            to: now,
          });
        }),
      ),
    );
    summaries.push(
      summarize(
        'activity.30d',
        await measure(options.iterations, async () => {
          await store.listActivity(30, now);
        }),
      ),
    );
    summaries.push(
      summarize(
        'transfer.30d',
        await measure(options.iterations, async () => {
          await store.queryTransfer(now - 30 * 24 * 60 * 60 * 1000, now);
        }),
      ),
    );
    summaries.push(
      summarize(
        'notifications.page',
        await measure(options.iterations, async () => {
          await store.listNotifications({
            offset: 0,
            limit: 100,
            unreadOnly: false,
            silence: 'include',
            category: null,
            from: null,
            to: null,
            sinceId: null,
          });
        }),
      ),
    );
    return {
      summaries,
      rssBytes: process.memoryUsage().rss,
      writeMs,
    };
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
};

/**
 * 输出人类可读报告
 * @param result 基准结果
 * @param options 参数
 */
const printReport = (
  result: { summaries: TimingSummary[]; rssBytes: number; writeMs: number },
  options: BenchOptions,
): void => {
  process.stdout.write(
    `任务 ${options.tasks}，文件/任务 ${options.files}，轮次 ${options.iterations}\n`,
  );
  process.stdout.write(
    `write: ${result.writeMs.toFixed(1)} ms，RSS: ${(result.rssBytes / 1024 / 1024).toFixed(1)} MiB\n`,
  );
  process.stdout.write('指标\tp50\tp95\tmin\tmax\n');
  result.summaries.forEach((item) => {
    process.stdout.write(
      `${item.name}\t${item.p50.toFixed(1)}\t${item.p95.toFixed(1)}\t${item.min.toFixed(1)}\t${item.max.toFixed(1)}\n`,
    );
  });
};

/**
 * CLI 入口
 */
const main = async (): Promise<void> => {
  const options = parseOptions(process.argv.slice(2));
  const result = await runBench(options);
  const desktop = runDesktopBench({
    tasks: options.tasks,
    files: Math.max(options.files, 5000),
    peers: options.peers,
    iterations: options.iterations,
  });
  if (options.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          tasks: options.tasks,
          files: options.files,
          peers: options.peers,
          iterations: options.iterations,
          writeMs: result.writeMs,
          rssBytes: result.rssBytes,
          summaries: result.summaries,
          desktop,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    printReport(result, options);
    printDesktopReport(desktop);
  }
  if (options.strict) {
    const slowServer = result.summaries.find(
      (item) => item.p95 > options.maxP95Ms,
    );
    const slowDesktop = desktop.summaries.find(
      (item) => item.p95 > options.maxDesktopP95Ms,
    );
    if (slowServer || slowDesktop || result.writeMs > options.maxWriteMs) {
      const detail = slowServer
        ? `${slowServer.name} p95=${slowServer.p95.toFixed(1)}ms`
        : slowDesktop
          ? `${slowDesktop.name} p95=${slowDesktop.p95.toFixed(2)}ms`
          : `write=${result.writeMs.toFixed(1)}ms`;
      process.stderr.write(`基准超过阈值：${detail}\n`);
      process.exitCode = 1;
    }
  }
};

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
