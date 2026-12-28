/**
 * rendererMemoryTelemetry 单测 — 渲染层内存遥测上报主进程侧处理：
 * 载荷归一化/校验（无效堆数据拒绝）、按窗口样本环有界、日志与 perf-watchdog 指标写入、
 * IPC 注册/处理与窗口身份解析（yunaWinId；未登记退化 wc-<id>）。
 */

jest.mock('electron', () => ({
  ipcMain: {
    removeHandler: jest.fn(),
    handle: jest.fn(),
  },
}));

jest.mock('../../logger', () => ({
  rendererMemoryLogger: { info: jest.fn() },
  errorLogger: { error: jest.fn() },
}));

jest.mock('../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowIdByWebContentsId: jest.fn(() => 'win-agent'),
  getYunaWindowSurfaceById: jest.fn(() => 'agent'),
}));

jest.mock('../perf/perfWatchdogRuntime', () => ({
  recordPerfSample: jest.fn(),
}));

import { ipcMain } from 'electron';
import { rendererMemoryLogger } from '../../logger';
import { getYunaWindowIdByWebContentsId, getYunaWindowSurfaceById } from '../../routerWin/ide/yunaAppWindow';
import { recordPerfSample } from '../perf/perfWatchdogRuntime';
import {
  RENDERER_MEMORY_SAMPLE_LIMIT,
  clearRendererMemoryTelemetry,
  formatRendererMemorySample,
  handleRendererMemoryReport,
  normalizeRendererMemoryReport,
  readRecentRendererMemory,
  recordRendererMemorySample,
  registerRendererMemoryIpc,
} from '../perf/rendererMemoryTelemetry';

/** 一份合法上报载荷 */
function makePayload(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sequence: 1,
    sampledAt: 1_700_000_000_000,
    heapUsedBytes: 100 * 1024 * 1024,
    heapTotalBytes: 120 * 1024 * 1024,
    heapLimitBytes: 8192 * 1024 * 1024,
    domNodes: 1234,
    documents: 3,
    visibility: 'visible',
    uptimeMs: 60_000,
    ...over,
  };
}

beforeEach(() => {
  clearRendererMemoryTelemetry();
  jest.clearAllMocks();
});

describe('normalizeRendererMemoryReport', () => {
  it('合法载荷归一为采样对象', () => {
    const sample = normalizeRendererMemoryReport('win-1', 'editor', makePayload());
    expect(sample).not.toBeNull();
    expect(sample).toMatchObject({
      winId: 'win-1',
      surface: 'editor',
      sequence: 1,
      heapUsedBytes: 100 * 1024 * 1024,
      heapTotalBytes: 120 * 1024 * 1024,
      heapLimitBytes: 8192 * 1024 * 1024,
      domNodes: 1234,
      documents: 3,
      visibility: 'visible',
    });
  });

  it('非对象或缺少有效堆数据返回 null', () => {
    expect(normalizeRendererMemoryReport('w', '', null)).toBeNull();
    expect(normalizeRendererMemoryReport('w', '', 'x')).toBeNull();
    expect(normalizeRendererMemoryReport('w', '', {})).toBeNull();
    expect(normalizeRendererMemoryReport('w', '', makePayload({ heapUsedBytes: 0 }))).toBeNull();
    expect(normalizeRendererMemoryReport('w', '', makePayload({ heapUsedBytes: -5 }))).toBeNull();
    expect(normalizeRendererMemoryReport('w', '', makePayload({ heapUsedBytes: Number.NaN }))).toBeNull();
  });
});

describe('recordRendererMemorySample', () => {
  it('写入专用日志并更新 watchdog 指标 rendererHeap / rendererNodes', () => {
    const sample = normalizeRendererMemoryReport('win-a', 'agent', makePayload())!;
    recordRendererMemorySample(sample);
    expect(rendererMemoryLogger.info).toHaveBeenCalledTimes(1);
    const line = (rendererMemoryLogger.info as jest.Mock).mock.calls[0][0] as string;
    expect(line).toContain('[RENDERER_MEMORY]');
    expect(line).toContain('win=win-a');
    expect(recordPerfSample).toHaveBeenCalledWith('rendererHeap', sample.heapUsedBytes);
    expect(recordPerfSample).toHaveBeenCalledWith('rendererNodes', sample.domNodes);
  });

  it('同窗口样本环有界（超出上限淘汰最旧）且顺序为旧→新', () => {
    for (let i = 1; i <= RENDERER_MEMORY_SAMPLE_LIMIT + 3; i += 1) {
      recordRendererMemorySample(
        normalizeRendererMemoryReport('win-a', 'agent', makePayload({ sequence: i, heapUsedBytes: i * 1024 * 1024 }))!,
      );
    }
    const samples = readRecentRendererMemory('win-a');
    expect(samples).toHaveLength(RENDERER_MEMORY_SAMPLE_LIMIT);
    expect(samples[0].sequence).toBe(4);
    expect(samples[samples.length - 1].sequence).toBe(RENDERER_MEMORY_SAMPLE_LIMIT + 3);
  });

  it('formatRendererMemorySample 含窗口、MB 堆与节点数', () => {
    const sample = normalizeRendererMemoryReport('win-a', 'agent', makePayload())!;
    const line = formatRendererMemorySample(sample);
    expect(line).toContain('surface=agent');
    expect(line).toContain('heap=100.0/120.0MB');
    expect(line).toContain('nodes=1234');
  });
});

describe('handleRendererMemoryReport', () => {
  it('按 sender webContents 解析窗口身份（yunaWinId + surface）并记录', () => {
    const ok = handleRendererMemoryReport(42, makePayload());
    expect(ok).toBe(true);
    expect(getYunaWindowIdByWebContentsId).toHaveBeenCalledWith(42);
    expect(getYunaWindowSurfaceById).toHaveBeenCalledWith('win-agent');
    const samples = readRecentRendererMemory('win-agent');
    expect(samples).toHaveLength(1);
    expect(samples[0].surface).toBe('agent');
  });

  it('未登记窗口退化为 wc-<webContentsId>；无效载荷拒绝', () => {
    (getYunaWindowIdByWebContentsId as jest.Mock).mockReturnValueOnce(null);
    expect(handleRendererMemoryReport(99, makePayload())).toBe(true);
    expect(readRecentRendererMemory('wc-99')).toHaveLength(1);
    expect(handleRendererMemoryReport(99, { heapUsedBytes: 0 })).toBe(false);
  });
});

describe('registerRendererMemoryIpc', () => {
  it('注册 IPC handler 并对合法载荷返回 ok:true', async () => {
    registerRendererMemoryIpc();
    expect(ipcMain.removeHandler).toHaveBeenCalledTimes(1);
    const handler = (ipcMain.handle as jest.Mock).mock.calls[0][1] as (
      event: { sender: { id: number } },
      payload: unknown,
    ) => Promise<{ ok: boolean }>;
    const result = await handler({ sender: { id: 7 } }, makePayload());
    expect(result).toEqual({ ok: true });
    expect(readRecentRendererMemory('win-agent')).toHaveLength(1);
  });
});
