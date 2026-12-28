/**
 * rendererMemoryTelemetry — 渲染进程内存遥测上报入口（主进程侧）。
 *
 * 渲染层每个 IDE 窗口周期（约 30s）通过 IPC 上报 JS 堆 / DOM 节点计数；
 * 主进程校验后按窗口记录有界样本环（供崩溃日志回溯）、写专用日志
 * （renderer_memory.log）并写入 perf-watchdog 指标（rendererHeap/rendererNodes 最新值）。
 */

import { ipcMain } from 'electron';
import { IpcMainKey } from '../../../consts';
import { rendererMemoryLogger } from '../../logger';
import {
  getYunaWindowIdByWebContentsId,
  getYunaWindowSurfaceById,
} from '../../routerWin/ide/yunaAppWindow';
import { recordPerfSample } from './perfWatchdogRuntime';

/** 单次渲染进程遥测上报（渲染层→主进程 IPC 载荷） */
export interface RendererMemoryReport {
  /** 自增序号（同窗口连续采样） */
  sequence?: number;
  /** 采样时间戳（渲染层 Date.now） */
  sampledAt?: number;
  /** JS 堆已用字节（performance.memory.usedJSHeapSize） */
  heapUsedBytes?: number;
  /** JS 堆总量字节 */
  heapTotalBytes?: number;
  /** JS 堆上限字节 */
  heapLimitBytes?: number;
  /** DOM 节点数 */
  domNodes?: number;
  /** 文档数 */
  documents?: number;
  /** 页面可见性 */
  visibility?: string;
  /** 渲染层运行时长（performance.now 毫秒） */
  uptimeMs?: number;
}

/** 归一化后的单窗口内存采样 */
export interface RendererMemorySample {
  /** 窗口身份（yunaWinId；未登记窗口为 wc-<webContentsId>） */
  winId: string;
  /** 窗口 surface（agent/editor 等；未知为空串） */
  surface: string;
  /** 上报序号 */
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

/** 单窗口保留的最大样本数（30s 粒度约覆盖 6 分钟） */
export const RENDERER_MEMORY_SAMPLE_LIMIT = 12;

/** 最多保留的窗口遥测条目（防窗口反复开关导致无界） */
const RENDERER_MEMORY_WINDOW_LIMIT = 32;

/** 各窗口最近样本（按上报顺序，最旧在队首） */
const samplesByWin = new Map<string, RendererMemorySample[]>();

/** 有限非负数归一（非法值回退 0） */
function finiteOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

/** 字符串字段归一（截断 maxLen） */
function shortString(value: unknown, maxLen = 32): string {
  return typeof value === 'string' ? value.slice(0, maxLen) : '';
}

/**
 * 校验并归一化一次渲染层上报。
 * @param winId 窗口身份
 * @param surface 窗口 surface
 * @param payload 渲染层载荷
 * @returns 归一化采样；非法载荷（非对象/无有效堆数据）返回 null
 */
export function normalizeRendererMemoryReport(
  winId: string,
  surface: string,
  payload: unknown,
): RendererMemorySample | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const raw = payload as RendererMemoryReport;
  /** 已用 JS 堆（必须为正数，缺失即视为无效上报） */
  const heapUsedBytes = finiteOrZero(raw.heapUsedBytes);
  if (heapUsedBytes <= 0) {
    return null;
  }
  return {
    winId: shortString(winId, 64) || 'unknown',
    surface: shortString(surface),
    sequence: finiteOrZero(raw.sequence),
    sampledAt: finiteOrZero(raw.sampledAt) || Date.now(),
    heapUsedBytes,
    heapTotalBytes: finiteOrZero(raw.heapTotalBytes),
    heapLimitBytes: finiteOrZero(raw.heapLimitBytes),
    domNodes: finiteOrZero(raw.domNodes),
    documents: finiteOrZero(raw.documents),
    visibility: shortString(raw.visibility),
    uptimeMs: finiteOrZero(raw.uptimeMs),
  };
}

/** 采样格式化（日志行，单位 MB 便于人读） */
export function formatRendererMemorySample(sample: RendererMemorySample): string {
  const toMb = (bytes: number): string => (bytes / 1_048_576).toFixed(1);
  return (
    `win=${sample.winId} surface=${sample.surface || '-'} seq=${sample.sequence} ` +
    `heap=${toMb(sample.heapUsedBytes)}/${toMb(sample.heapTotalBytes)}MB ` +
    `limit=${toMb(sample.heapLimitBytes)}MB nodes=${sample.domNodes} docs=${sample.documents} ` +
    `vis=${sample.visibility || '-'} uptime=${Math.round(sample.uptimeMs / 1000)}s`
  );
}

/**
 * 记录一条已校验的渲染进程内存采样：
 * 写入窗口样本环（有界）、落盘日志并更新 perf-watchdog 指标。
 * @param sample 归一化采样
 */
export function recordRendererMemorySample(sample: RendererMemorySample): void {
  /** 该窗口已有样本环 */
  const prev = samplesByWin.get(sample.winId);
  /** 新样本环（超出上限时淘汰最旧样本） */
  const next = prev ? [...prev, sample] : [sample];
  if (next.length > RENDERER_MEMORY_SAMPLE_LIMIT) {
    next.splice(0, next.length - RENDERER_MEMORY_SAMPLE_LIMIT);
  }
  // info 重插 Map 使该窗口成为最近条目（超限时淘汰最久未上报的窗口）
  samplesByWin.delete(sample.winId);
  samplesByWin.set(sample.winId, next);
  if (samplesByWin.size > RENDERER_MEMORY_WINDOW_LIMIT) {
    const oldest = samplesByWin.keys().next().value;
    if (oldest !== undefined) {
      samplesByWin.delete(oldest);
    }
  }
  rendererMemoryLogger.info(`[RENDERER_MEMORY] ${formatRendererMemorySample(sample)}`);
  recordPerfSample('rendererHeap', sample.heapUsedBytes);
  recordPerfSample('rendererNodes', sample.domNodes);
}

/**
 * 处理一次来自渲染层的 IPC 上报（解析窗口身份 → 归一化 → 记录）。
 * @param senderWebContentsId 发送方 webContents id
 * @param payload 上报载荷
 * @returns 是否被接受
 */
export function handleRendererMemoryReport(senderWebContentsId: number, payload: unknown): boolean {
  /** 窗口身份（yuna 窗口取 yunaWinId；未登记窗口退化为 wc-<id>） */
  const winId =
    getYunaWindowIdByWebContentsId(senderWebContentsId) ?? `wc-${senderWebContentsId}`;
  /** 窗口 surface（未登记/宿主窗口为空） */
  const surface = getYunaWindowIdByWebContentsId(senderWebContentsId)
    ? getYunaWindowSurfaceById(winId) ?? ''
    : '';
  const sample = normalizeRendererMemoryReport(winId, surface, payload);
  if (!sample) {
    return false;
  }
  try {
    recordRendererMemorySample(sample);
  } catch {
    // info 遥测写入异常不得影响渲染层调用方
    return false;
  }
  return true;
}

/** 注册渲染进程内存遥测 IPC（重复调用先移除旧 handler，避免 Electron 抛已注册异常） */
export function registerRendererMemoryIpc(): void {
  ipcMain.removeHandler(IpcMainKey.RendererMemoryReport);
  ipcMain.handle(IpcMainKey.RendererMemoryReport, (event, payload: unknown) => {
    try {
      return { ok: handleRendererMemoryReport(event.sender.id, payload) };
    } catch {
      // info IPC handler 不得抛错（调用方为周期采样，失败静默）
      return { ok: false };
    }
  });
}

/** 读取某窗口最近的内存样本（按时间升序，最旧在前；无样本返回空数组） */
export function readRecentRendererMemory(winId: string): readonly RendererMemorySample[] {
  return samplesByWin.get(winId) ?? [];
}

/** 清空全部窗口遥测样本（测试/退出清理用） */
export function clearRendererMemoryTelemetry(): void {
  samplesByWin.clear();
}
