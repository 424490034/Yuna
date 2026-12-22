/**
 * changeJournalComputeWorkerCore — 变更日志重计算下沉 worker。
 *
 * 把会话落盘的序列化/压缩移出请求热路径：
 * - lineDelta（原生 diff）、sha256 摘要与 gzip 压缩在独立 worker 线程计算；
 * - 主线程只写已准备好的压缩字节与日志行；worker 不可用/超时时返回 null，调用方回退本线程计算；
 * - 与主线程同口径：单次快照 ≤8MB、增量内联阈值 4096 字符、sum 取 sha256 前 16 位。
 */

import { Worker } from 'node:worker_threads';
import { resolveNativeAddonPath } from '../../../native/nativeAddonLoader';
import type { LineDelta } from './changeLineDeltaCore';

/** 单次快照上限（与主线程 MAX_BLOB_BYTES 同口径） */
const MAX_BLOB_BYTES = 8 * 1024 * 1024;
/** 增量内联阈值（与主线程 INLINE_DELTA_CHARS 同口径） */
const INLINE_DELTA_CHARS = 4096;
/** 单次请求超时（毫秒） */
const REQUEST_TIMEOUT_MS = 10_000;
/** 空闲回收（毫秒） */
const IDLE_TIMEOUT_MS = 30_000;

/** 预压缩 blob 结果 */
export interface ComputedBlob {
  /** 内容寻址键 */
  key: string;
  /** gzip 后字节 */
  gzipped: Uint8Array;
}

/** 增量结果：内联数组或预压缩 blob */
export interface ComputedDelta {
  inline?: LineDelta;
  blob?: ComputedBlob;
}

/** 一次变更记录的计算结果（主线程只做落盘） */
export interface ComputedChangeJournal {
  stored: boolean;
  base?: ComputedBlob | null;
  gap?: ComputedDelta;
  edit?: ComputedDelta;
  sum?: string;
}

/** 计算输入 */
export interface ChangeJournalComputeInput {
  before: string | null;
  after: string | null;
  tip?: string | null;
  needBase?: boolean;
}

/** 最小 worker 句柄（可注入测试） */
export interface ComputeWorkerHandle {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (value: unknown) => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  on(event: 'exit', listener: (code: number) => void): void;
  terminate(): Promise<unknown> | void;
  unref?(): void;
}

/** 宿主依赖 */
export interface ChangeJournalComputeDeps {
  createWorker?: () => ComputeWorkerHandle;
  timeoutMs?: number;
  idleMs?: number;
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 解析原生 diff addon 路径（不存在传 undefined，worker 降级整块替换） */
function resolveDiffAddonPath(): string | undefined {
  try {
    return resolveNativeAddonPath()?.addonPath;
  } catch {
    return undefined;
  }
}

/** worker 自包含源码（node 内置 + 可选原生 diff） */
const changeJournalWorkerSource = `
'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { createRequire } = require('node:module');

const MAX_BLOB_BYTES = ${MAX_BLOB_BYTES};
const INLINE_DELTA_CHARS = ${INLINE_DELTA_CHARS};
let diffLineRuns = null;
if (workerData && workerData.addonPath) {
  try {
    const projectRequire = createRequire((workerData.appPath || process.cwd()) + '/');
    const addon = projectRequire(workerData.addonPath);
    if (addon && typeof addon.diffLineRuns === 'function') diffLineRuns = addon.diffLineRuns.bind(addon);
  } catch {
    diffLineRuns = null;
  }
}

function toLines(text) { return text === null ? [] : text.split('\\n'); }
function lineDelta(from, to) {
  if (from.length === 0 || to.length === 0 || typeof diffLineRuns !== 'function') {
    return [[0, from.length, to.slice()]];
  }
  let head = 0;
  const shorter = Math.min(from.length, to.length);
  while (head < shorter && from[head] === to[head]) head += 1;
  let tail = 0;
  while (tail < shorter - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail += 1;
  const a = from.slice(head, from.length - tail);
  const b = to.slice(head, to.length - tail);
  const regions = [];
  let changed = 0;
  let i = 0;
  let j = 0;
  let open = null;
  let fallback = false;
  try {
    const runs = diffLineRuns(a.join('\\n'), b.join('\\n'));
    for (const run of runs) {
      const count = run.count;
      if (!run.added && !run.removed) {
        if (open) { regions.push(open); open = null; }
        i += count;
        j += count;
        continue;
      }
      changed += count;
      if (changed > 1024) { fallback = true; break; }
      if (!open) open = { i1: i, i2: i, j1: j, j2: j };
      if (run.removed) { i += count; open.i2 = i; }
      else { j += count; open.j2 = j; }
    }
    if (fallback) return [[0, from.length, to.slice()]];
    if (open) regions.push(open);
    return regions.map((r) => [head + r.i1, r.i2 - r.i1, b.slice(r.j1, r.j2)]);
  } catch {
    return [[0, from.length, to.slice()]];
  }
}
function sha16(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}
function gzipBlob(text) {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.byteLength > MAX_BLOB_BYTES) return null;
  const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 20);
  const key = bytes.byteLength.toString(36) + '-' + hash;
  const gz = zlib.gzipSync(bytes);
  return { key, gzipped: new Uint8Array(gz.buffer, gz.byteOffset, gz.byteLength) };
}
function deltaResult(delta) {
  const json = JSON.stringify(delta);
  if (json.length <= INLINE_DELTA_CHARS) return { inline: delta };
  const blob = gzipBlob(json);
  return blob ? { blob } : { inline: delta };
}

parentPort.on('message', (message) => {
  if (!message || typeof message !== 'object') return;
  const id = message.id;
  try {
    const before = message.before === null ? null : String(message.before);
    const after = message.after === null ? null : String(message.after);
    const stored = [before, after].every((text) => text === null || (text.length <= MAX_BLOB_BYTES && !text.includes('\\0')));
    const result = { stored };
    if (stored) {
      if (message.needBase && before !== null) result.base = gzipBlob(before);
      if (message.tip !== undefined && message.tip !== null && message.tip !== before) {
        result.gap = deltaResult(lineDelta(toLines(message.tip), toLines(before)));
      }
      result.edit = deltaResult(lineDelta(toLines(before), toLines(after)));
      result.sum = sha16(after === null ? '-' : after);
    }
    parentPort.postMessage({ id, ok: true, result });
  } catch (error) {
    parentPort.postMessage({ id, ok: false, error: error && error.message ? String(error.message) : String(error) });
  }
});
`;

/** 释放字符串引用的 worker 单例 */
let worker: ComputeWorkerHandle | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let pending: {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
} | null = null;
let seq = 0;
/** 串行队列：一次只向 worker 发送一个重计算请求，避免 pending 单槽位被并发覆盖 */
let computeQueue: Promise<void> = Promise.resolve();
let cachedDeps: ChangeJournalComputeDeps = {};

/** 清理空闲定时器 */
function clearIdle(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

/** 终止并释放 worker（同时拒绝在途请求） */
function resetWorker(reason?: Error): void {
  clearIdle();
  const current = worker;
  worker = null;
  if (current) {
    try { void current.terminate(); } catch { /* 已退出 */ }
  }
  if (pending) {
    const request = pending;
    pending = null;
    clearTimeout(request.timer);
    request.reject(reason ?? new Error('change journal worker reset'));
  }
}

/** 安排空闲回收 */
function scheduleIdle(): void {
  clearIdle();
  if (!worker || pending) return;
  const idleMs = cachedDeps.idleMs ?? IDLE_TIMEOUT_MS;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (!pending) resetWorker();
  }, idleMs);
  idleTimer.unref?.();
}

/** 取或创建 worker */
function ensureWorker(deps: ChangeJournalComputeDeps): ComputeWorkerHandle {
  if (worker) return worker;
  cachedDeps = deps;
  const created = deps.createWorker
    ? deps.createWorker()
    : (new Worker(changeJournalWorkerSource, {
        eval: true,
        workerData: { appPath: process.cwd(), addonPath: resolveDiffAddonPath() },
      }) as unknown as ComputeWorkerHandle);
  created.on('message', (value) => {
    if (!isRecord(value) || typeof value.id !== 'string' || !pending) return;
    const request = pending;
    pending = null;
    clearTimeout(request.timer);
    if (value.ok === true) request.resolve(value.result);
    else request.reject(new Error(typeof value.error === 'string' ? value.error : 'change journal worker failed'));
    scheduleIdle();
  });
  created.on('error', (error) => resetWorker(error instanceof Error ? error : new Error(String(error))));
  created.on('exit', (code) => {
    if (worker === created) resetWorker(new Error('change journal worker 退出（code=' + code + '）'));
  });
  created.unref?.();
  worker = created;
  return created;
}

/**
 * 在 worker 中计算一次变更日志（失败/超时返回 null，由调用方在主线程降级计算）。
 * 串行处理每次请求，避免并发大文本重复占用内存。
 */
async function computeChangeJournalAttempt(
  input: ChangeJournalComputeInput,
  deps: ChangeJournalComputeDeps = {},
): Promise<ComputedChangeJournal | null> {
  const timeoutMs = deps.timeoutMs ?? cachedDeps.timeoutMs ?? REQUEST_TIMEOUT_MS;
  let current: ComputeWorkerHandle;
  try {
    current = ensureWorker(deps);
  } catch {
    return null;
  }
  const id = String(++seq);
  try {
    const result = await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        resetWorker(new Error('change journal compute timeout'));
      }, timeoutMs);
      timer.unref?.();
      pending = { resolve, reject, timer };
      try {
        current.postMessage({
          id,
          before: input.before,
          after: input.after,
          ...(input.tip !== undefined ? { tip: input.tip } : {}),
          ...(input.needBase ? { needBase: true } : {}),
        });
      } catch (error) {
        pending = null;
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    if (!isRecord(result) || typeof result.stored !== 'boolean') return null;
    return result as unknown as ComputedChangeJournal;
  } catch {
    return null;
  } finally {
    scheduleIdle();
  }
}

/**
 * 串行化的对外入口：同进程多个写工具并发时依次发送到同一个 worker。
 * worker 失败/超时返回 null，调用方走本线程回退（保留日志记录语义）。
 */
export function computeChangeJournalOffMain(
  input: ChangeJournalComputeInput,
  deps: ChangeJournalComputeDeps = {},
): Promise<ComputedChangeJournal | null> {
  const run = computeQueue.then(
    () => computeChangeJournalAttempt(input, deps),
    () => computeChangeJournalAttempt(input, deps),
  );
  computeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** 测试清理 worker */
export function disposeChangeJournalComputeWorkerForTest(): void {
  resetWorker();
  cachedDeps = {};
}

/** 供测试读取 worker 源码（用于验证转义与纯 JS 降级） */
export const changeJournalComputeWorkerSource = changeJournalWorkerSource;
