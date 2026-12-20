/**
 * dsh-kernel-benchmark — dsh 内核基础能力性能基线。
 * 运行：node --expose-gc --import tsx scripts/perf/dsh-kernel-benchmark.ts [--out docs/perf/dsh-kernel-benchmark.md]
 */
import { performance } from 'node:perf_hooks';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { appendChunkedList, iterateChunkedList, type ChunkedList } from '@deepseek-ai/dsh-chunked-list';
import { Deque } from '@deepseek-ai/dsh-deque';
import { truncateWithoutSplittingSurrogatePair } from '@deepseek-ai/dsh-output-retention';
import { deadline } from '@deepseek-ai/dsh-timeout';
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
import { resolveRgPath } from '@deepseek-ai/dsh-util-ripgrep';

/** 单个测量结果 */
interface Measurement {
  durationMs: number;
  peakDeltaMiB: number;
}

/** 对比场景结果 */
interface ScenarioResult {
  name: string;
  detail: string;
  baseline: Measurement;
  optimized: Measurement;
}

/** 清理堆内存后测量同步任务 */
function measureSync(work: (sample: () => void) => void): Measurement {
  global.gc?.();
  const before = process.memoryUsage().heapUsed;
  let peak = before;
  const sample = (): void => {
    peak = Math.max(peak, process.memoryUsage().heapUsed);
  };
  const started = performance.now();
  work(sample);
  return {
    durationMs: performance.now() - started,
    peakDeltaMiB: Math.max(0, peak - before) / 1024 / 1024,
  };
}

/** 清理堆内存后测量异步任务 */
async function measureAsync(work: (sample: () => void) => Promise<void>): Promise<Measurement> {
  global.gc?.();
  const before = process.memoryUsage().heapUsed;
  let peak = before;
  const sample = (): void => {
    peak = Math.max(peak, process.memoryUsage().heapUsed);
  };
  const started = performance.now();
  await work(sample);
  return {
    durationMs: performance.now() - started,
    peakDeltaMiB: Math.max(0, peak - before) / 1024 / 1024,
  };
}

/** 构造轻量测试对象 */
function makeEntry(index: number): { id: string; value: number } {
  return { id: `item-${index}`, value: index };
}

/** 会话完整数组复制对比分块追加 */
function benchmarkSessionAppend(count: number): ScenarioResult {
  const items = Array.from({ length: count }, (_, index) => makeEntry(index));
  const baseline = measureSync((sample) => {
    let list: Array<{ id: string; value: number }> = [];
    for (const item of items) {
      list = [...list, item];
      if (list.length % 256 === 0) sample();
    }
  });
  const optimized = measureSync((sample) => {
    let head: ChunkedList<{ id: string; value: number }> | undefined;
    for (let index = 0; index < items.length; index += 1) {
      head = appendChunkedList(head, items[index]!);
      if (index % 256 === 0) sample();
    }
    for (const item of iterateChunkedList(head)) {
      void item;
    }
  });
  return {
    name: '会话历史追加',
    detail: `${count} 项完整数组复制 vs 分块追加`,
    baseline,
    optimized,
  };
}

/** FIFO 队列 Array.shift 对比 Deque */
function benchmarkFifo(count: number): ScenarioResult {
  const items = Array.from({ length: count }, (_, index) => index);
  const baseline = measureSync((sample) => {
    const queue = [...items];
    while (queue.length > 0) {
      queue.shift();
      if (queue.length % 4096 === 0) sample();
    }
  });
  const optimized = measureSync((sample) => {
    const queue = new Deque<number>();
    for (const item of items) queue.pushBack(item);
    while (queue.size > 0) {
      queue.popFront();
      if (queue.size % 4096 === 0) sample();
    }
  });
  return { name: 'FIFO 队列', detail: `${count} 次出队`, baseline, optimized };
}

/** UTF-16 字符截断对比 DSH 安全截断 */
function benchmarkTruncate(count: number): ScenarioResult {
  const text = `前缀${'a'.repeat(64 * 1024)}😀尾部`;
  const baseline = measureSync((sample) => {
    for (let index = 0; index < count; index += 1) {
      void text.slice(0, 4096);
      if (index % 512 === 0) sample();
    }
  });
  const optimized = measureSync((sample) => {
    for (let index = 0; index < count; index += 1) {
      void truncateWithoutSplittingSurrogatePair(text, 4096);
      if (index % 512 === 0) sample();
    }
  });
  return { name: '文本截断', detail: `${count} 次 64KB 文本截断`, baseline, optimized };
}

/** 定时器创建释放对比 DSH deadline */
async function benchmarkTimeout(count: number): Promise<ScenarioResult> {
  const baseline = await measureAsync(async (sample) => {
    for (let index = 0; index < count; index += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 60_000);
      clearTimeout(timer);
      controller.abort();
      if (index % 200 === 0) sample();
    }
  });
  const optimized = await measureAsync(async (sample) => {
    for (let index = 0; index < count; index += 1) {
      const item = deadline(undefined, 60_000, 'BENCHMARK_TIMEOUT');
      item[Symbol.dispose]();
      if (index % 200 === 0) sample();
    }
  });
  return { name: '超时信号', detail: `${count} 次创建与释放`, baseline, optimized };
}

/** 普通写入对比 DSH 原子写入 */
async function benchmarkAtomicWrite(count: number): Promise<ScenarioResult> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-kernel-bench-'));
  try {
    const baseline = await measureAsync(async (sample) => {
      for (let index = 0; index < count; index += 1) {
        await fs.writeFile(path.join(root, `plain-${index}.txt`), 'kernel-benchmark');
        if (index % 10 === 0) sample();
      }
    });
    const optimized = await measureAsync(async (sample) => {
      for (let index = 0; index < count; index += 1) {
        await writeFileAtomic(path.join(root, `atomic-${index}.txt`), 'kernel-benchmark', { mode: 0o600 });
        if (index % 10 === 0) sample();
      }
    });
    return { name: '文件写入', detail: `${count} 个小文件顺序写入`, baseline, optimized };
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

/** 生成 Markdown 报告 */
function renderMarkdown(results: ScenarioResult[], rgResolveMs: number): string {
  const rows = results.map((item) => `| ${item.name} | ${item.detail} | ${item.baseline.durationMs.toFixed(2)} | ${item.baseline.peakDeltaMiB.toFixed(2)} | ${item.optimized.durationMs.toFixed(2)} | ${item.optimized.peakDeltaMiB.toFixed(2)} |`).join('\n');
  return `# DSH 内核基础能力性能基线

> 自动生成；数值受机器、Node 版本和缓存状态影响，用于同机前后对比。

- 时间：${new Date().toISOString()}
- 平台：${os.platform()} ${os.release()} ${os.arch()}
- CPU：${os.cpus()[0]?.model ?? 'unknown'}
- Node：${process.version}
- 内存：${(os.totalmem() / 1024 / 1024 / 1024).toFixed(1)} GiB
- Ripgrep 路径解析（缓存后 100 次）：${rgResolveMs.toFixed(3)} ms

| 场景 | 说明 | 基线耗时 ms | 基线路峰 MiB | 优化耗时 ms | 优化堆峰 MiB |
|---|---|---:|---:|---:|---:|
${rows}

## 解释边界

- 会话追加基线模拟每次复制完整数组；优化列使用 DSH 分块结构。
- 文件写入基线是普通 writeFile；优化列包含原子发布、权限和 Windows 重试语义。
- 堆峰为测量起点后的 heapUsed 增量峰值，依赖 GC 状态。
`;
}

/** 执行全部基准并输出 Markdown */
async function main(): Promise<void> {
  const countArg = process.argv.indexOf('--count');
  const sessionCount = countArg > 0 ? Number(process.argv[countArg + 1]) : 5000;
  const rgPath = await resolveRgPath();
  if (!rgPath) throw new Error('ripgrep path unavailable');
  const rgStarted = performance.now();
  for (let index = 0; index < 100; index += 1) await resolveRgPath();
  const rgResolveMs = performance.now() - rgStarted;
  const results: ScenarioResult[] = [
    benchmarkSessionAppend(sessionCount),
    benchmarkFifo(50_000),
    benchmarkTruncate(10_000),
    await benchmarkTimeout(2_000),
    await benchmarkAtomicWrite(40),
  ];
  const report = renderMarkdown(results, rgResolveMs);
  const outArg = process.argv.indexOf('--out');
  if (outArg > 0) await fs.writeFile(process.argv[outArg + 1], report, 'utf8');
  process.stdout.write(report);
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
