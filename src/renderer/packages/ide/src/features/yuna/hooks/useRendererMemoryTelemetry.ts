/**
 * 渲染进程内存遥测上报 hook。
 *
 * 口径：
 * - 每 30s 采集一次 JS 堆（performance.memory）与 DOM 节点计数，经 IPC 上报主进程；
 * - 主进程落 renderer_memory.log 并写入 perf-watchdog（rendererHeap/rendererNodes）；
 * - agent / editor 窗口各自上报一份，窗口身份由主进程按 sender 解析；
 * - 浏览器环境（无 electron ipc）静默跳过；上报失败静默（下个周期重试）。
 */
import { useEffect } from 'react';
import { IpcMainKey } from '../../../../../../../main/consts';

/** 采样上报周期（毫秒） */
export const RENDERER_MEMORY_REPORT_INTERVAL_MS = 30_000;

/** 首帧上报延迟（毫秒）：避开启动渲染高峰 */
export const RENDERER_MEMORY_FIRST_REPORT_DELAY_MS = 5_000;

/** performance.memory 的最小结构（Chromium 专有，标准类型库未声明） */
type PerformanceMemoryInfo = {
  /** JS 堆已用字节 */
  usedJSHeapSize: number;
  /** JS 堆总量字节 */
  totalJSHeapSize: number;
  /** JS 堆上限字节 */
  jsHeapSizeLimit: number;
};

/** 单帧遥测载荷（与主进程 RendererMemoryReport 同形） */
export interface RendererMemoryReportPayload {
  /** 自增序号 */
  sequence: number;
  /** 采样时间戳 */
  sampledAt: number;
  /** JS 堆已用字节 */
  heapUsedBytes: number;
  /** JS 堆总量字节 */
  heapTotalBytes: number;
  /** JS 堆上限字节 */
  heapLimitBytes: number;
  /** DOM 节点数 */
  domNodes: number;
  /** 文档数 */
  documents: number;
  /** 页面可见性 */
  visibility: string;
  /** 渲染层运行时长（毫秒） */
  uptimeMs: number;
}

/** 读取 JS 堆信息（非 Chromium/不可用时返回 null） */
function readHeapMemory(): PerformanceMemoryInfo | null {
  const memory = (performance as Performance & { memory?: PerformanceMemoryInfo }).memory;
  if (!memory || typeof memory.usedJSHeapSize !== 'number' || !Number.isFinite(memory.usedJSHeapSize)) {
    return null;
  }
  return memory;
}

/**
 * 构造一帧遥测载荷。
 * @param sequence 自增序号
 * @returns 载荷；堆信息不可用时返回 null
 */
export function buildRendererMemoryReport(sequence: number): RendererMemoryReportPayload | null {
  const heap = readHeapMemory();
  if (!heap) {
    return null;
  }
  return {
    sequence,
    sampledAt: Date.now(),
    heapUsedBytes: Math.max(0, Math.round(heap.usedJSHeapSize)),
    heapTotalBytes: Math.max(0, Math.round(heap.totalJSHeapSize)),
    heapLimitBytes: Math.max(0, Math.round(heap.jsHeapSizeLimit)),
    domNodes: typeof document !== 'undefined' ? document.getElementsByTagName('*').length : 0,
    documents: typeof document !== 'undefined' ? 1 : 0,
    visibility: typeof document !== 'undefined' ? document.visibilityState : 'unknown',
    uptimeMs: Math.max(0, Math.round(performance.now())),
  };
}

/**
 * 上报一帧遥测（IPC invoke，失败静默）。
 * @param sequence 自增序号
 * @returns 是否已发出
 */
export function reportRendererMemoryOnce(sequence: number): boolean {
  const ipc = typeof window !== 'undefined' ? window.electron?.ipcRenderer : undefined;
  if (!ipc) {
    return false;
  }
  const report = buildRendererMemoryReport(sequence);
  if (!report) {
    return false;
  }
  // info 上报失败静默：下个周期重试，不影响窗口其它能力
  void ipc.invokeMessage(IpcMainKey.RendererMemoryReport, [report]).catch(() => undefined);
  return true;
}

/** 挂载期定期上报渲染进程内存（卸载清理定时器） */
export function useRendererMemoryTelemetry(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || !window.electron?.ipcRenderer) {
      return undefined;
    }
    /** 上报序号（同窗口连续自增） */
    let sequence = 0;
    /** 周期上报一帧 */
    const tick = (): void => {
      sequence += 1;
      reportRendererMemoryOnce(sequence);
    };
    // info 挂载后稍延迟上报首帧，避免与启动渲染高峰竞争
    const firstTimer = window.setTimeout(tick, RENDERER_MEMORY_FIRST_REPORT_DELAY_MS);
    const timer = window.setInterval(tick, RENDERER_MEMORY_REPORT_INTERVAL_MS);
    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(timer);
    };
  }, []);
}
