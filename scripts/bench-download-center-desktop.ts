import { performance } from 'node:perf_hooks';
import type { DownloadTaskView } from '../src/renderer/src/features/downloadFiles/pages/Downloads/types';
import { filterAndSortTasks } from '../src/renderer/src/features/downloadFiles/pages/Downloads/utils/filter';
import {
  computeVirtualWindow,
  resolveScrollTopForIndex,
} from '../src/renderer/src/features/downloadFiles/components/ui/virtualListWindow';
import {
  FILES_INITIAL_LIMIT,
  PEERS_INITIAL_LIMIT,
  limitSlice,
} from '../src/renderer/src/features/downloadFiles/pages/Downloads/components/Inspector/utils/limits';

/** 桌面基准参数 */
export interface DesktopBenchOptions {
  /** 任务规模 */
  tasks: number;
  /** 每任务文件规模 */
  files: number;
  /** 节点规模 */
  peers: number;
  /** 执行轮次 */
  iterations: number;
}

/** 桌面耗时统计 */
export interface DesktopTimingSummary {
  /** 指标名 */
  name: string;
  /** 中位数 */
  p50: number;
  /** 95 分位 */
  p95: number;
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
}

/** 桌面基准结果 */
export interface DesktopBenchResult {
  /** 耗时统计 */
  summaries: DesktopTimingSummary[];
  /** 进程常驻内存 */
  rssBytes: number;
  /** 首屏挂载任务行数 */
  mountedRows: number;
  /** 首屏挂载文件行数 */
  mountedFiles: number;
  /** 首屏挂载节点行数 */
  mountedPeers: number;
}

/** 任务行高 */
const ROW_HEIGHT = 36;

/** 列表可视高度 */
const VIEWPORT_HEIGHT = 324;

/**
 * 生成桌面任务样本
 * @param count 任务数量
 * @returns 任务样本
 */
const buildTasks = (count: number): DownloadTaskView[] => {
  const now = Date.now();
  return Array.from({ length: count }, (_unused, index) => ({
    id: `task-${index}`,
    name: `benchmark-task-${index}.bin`,
    type: index % 5 === 0 ? 'bt' : 'http',
    status: index % 3 === 0 ? 'active' : 'complete',
    tone: index % 3 === 0 ? 'downloading' : 'completed',
    statusText: index % 3 === 0 ? '下载中' : '已完成',
    totalBytes: 1024 * 1024,
    completedBytes: index % 3 === 0 ? 512 * 1024 : 1024 * 1024,
    downloadSpeed: index % 3 === 0 ? 1024 : 0,
    uploadSpeed: 0,
    connections: 8,
    etaSeconds: index % 3 === 0 ? 600 : null,
    dir: '/downloads/benchmark',
    createdAt: now - index * 1000,
    finishedAt: index % 3 === 0 ? 0 : now - index * 1000,
    errorMessage: '',
    isBitTorrent: index % 5 === 0,
    uris: [`https://example.com/benchmark-task-${index}.bin`],
    isSeeding: false,
  }));
};

/**
 * 计算分位值
 * @param values 样本
 * @param ratio 分位
 * @returns 分位值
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
 * @returns 汇总结果
 */
const summarize = (
  name: string,
  values: number[],
): DesktopTimingSummary => ({
  name,
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
  min: Math.min(...values),
  max: Math.max(...values),
});

/**
 * 执行同步操作并采样
 * @param iterations 轮次
 * @param operation 操作
 * @returns 耗时样本
 */
const measureSync = (iterations: number, operation: () => void): number[] => {
  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const started = performance.now();
    operation();
    samples.push(performance.now() - started);
  }
  return samples;
};

/**
 * 执行桌面与服务端共享逻辑基准
 * 覆盖虚拟窗口、滚动定位、筛选排序、检查器增量切片
 * @param options 基准参数
 * @returns 基准结果
 */
export const runDesktopBench = (
  options: DesktopBenchOptions,
): DesktopBenchResult => {
  const tasks = buildTasks(options.tasks);
  const files = Array.from({ length: options.files }, (_unused, index) => ({
    index: `${index + 1}`,
    path: `/downloads/benchmark/file-${index}.bin`,
    length: '1024',
    completedLength: '1024',
    selected: 'true',
    uris: [],
  }));
  const peers = Array.from({ length: options.peers }, (_unused, index) => ({
    ip: `10.0.${Math.floor(index / 250)}.${index % 250}`,
    port: `${6000 + index}`,
  }));
  const summaries: DesktopTimingSummary[] = [];
  summaries.push(
    summarize(
      'desktop.virtual-window',
      measureSync(options.iterations, () => {
        for (let round = 0; round < 2000; round += 1) {
          computeVirtualWindow({
            itemCount: tasks.length,
            rowHeight: ROW_HEIGHT,
            viewportHeight: VIEWPORT_HEIGHT,
            scrollTop: (round * 37) % (tasks.length * ROW_HEIGHT),
            overscan: 5,
          });
        }
      }),
    ),
  );
  summaries.push(
    summarize(
      'desktop.scroll-target',
      measureSync(options.iterations, () => {
        for (let round = 0; round < 2000; round += 1) {
          resolveScrollTopForIndex({
            index: (round * 97) % tasks.length,
            itemCount: tasks.length,
            rowHeight: ROW_HEIGHT,
            viewportHeight: VIEWPORT_HEIGHT,
            scrollTop: (round * 53) % (tasks.length * ROW_HEIGHT),
          });
        }
      }),
    ),
  );
  summaries.push(
    summarize(
      'desktop.filter-sort',
      measureSync(options.iterations, () => {
        filterAndSortTasks({
          tasks,
          search: '',
          sortColumn: 'createdAt',
          sortDirection: 'desc',
        });
      }),
    ),
  );
  summaries.push(
    summarize(
      'desktop.inspector.files',
      measureSync(options.iterations, () => {
        limitSlice(files, FILES_INITIAL_LIMIT);
      }),
    ),
  );
  summaries.push(
    summarize(
      'desktop.inspector.peers',
      measureSync(options.iterations, () => {
        limitSlice(peers, PEERS_INITIAL_LIMIT);
      }),
    ),
  );
  const windowRange = computeVirtualWindow({
    itemCount: tasks.length,
    rowHeight: ROW_HEIGHT,
    viewportHeight: VIEWPORT_HEIGHT,
    scrollTop: 0,
    overscan: 5,
  });
  return {
    summaries,
    rssBytes: process.memoryUsage().rss,
    mountedRows: windowRange.endIndex - windowRange.startIndex,
    mountedFiles: limitSlice(files, FILES_INITIAL_LIMIT).items.length,
    mountedPeers: limitSlice(peers, PEERS_INITIAL_LIMIT).items.length,
  };
};

/**
 * 输出桌面基准报告
 * @param result 基准结果
 */
export const printDesktopReport = (result: DesktopBenchResult): void => {
  process.stdout.write(
    `桌面首屏挂载：任务 ${result.mountedRows} 行，文件 ${result.mountedFiles} 行，节点 ${result.mountedPeers} 行；RSS ${(result.rssBytes / 1024 / 1024).toFixed(1)} MiB\n`,
  );
  process.stdout.write('桌面指标\tp50\tp95\tmin\tmax\n');
  result.summaries.forEach((item) => {
    process.stdout.write(
      `${item.name}\t${item.p50.toFixed(2)}\t${item.p95.toFixed(2)}\t${item.min.toFixed(2)}\t${item.max.toFixed(2)}\n`,
    );
  });
};
