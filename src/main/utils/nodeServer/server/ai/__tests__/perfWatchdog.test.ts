/**
 * 性能看门狗诊断快照 RPC 测试：成功快照、分维抑制次数、明确错误。
 */

import { buildRpcPerfDimensions } from '../../../../aiRuntime/perf/perfDimensions';
import { PerfWatchdog } from '../../../../aiRuntime/perf/perfWatchdogCore';
import {
  readPerfWatchdogRawSamples,
  readPerfWatchdogSnapshot,
} from '../../../../aiRuntime/perf/perfWatchdogRuntime';
import {
  readPerfWatchdogRawSamplesHandler,
  readPerfWatchdogSnapshotHandler,
} from '../perfWatchdog';

jest.mock('../../../../aiRuntime/perf/perfWatchdogRuntime', () => ({
  readPerfWatchdogSnapshot: jest.fn(),
  readPerfWatchdogRawSamples: jest.fn(),
}));

/** 被 mock 的快照读取器 */
const mockedReadSnapshot = readPerfWatchdogSnapshot as jest.MockedFunction<
  typeof readPerfWatchdogSnapshot
>;
/** 被 mock 的原始采样读取器 */
const mockedReadRawSamples = readPerfWatchdogRawSamples as jest.MockedFunction<
  typeof readPerfWatchdogRawSamples
>;

/** 下载维度键 */
const DOWNLOAD_KEY = 'rpc|routeGroup=common|ioClass=download|stream=0';

describe('readPerfWatchdogSnapshotHandler', () => {
  beforeEach(() => {
    mockedReadSnapshot.mockReset();
    mockedReadRawSamples.mockReset();
  });

  it('返回总览 P95/阈值/告警与有界最近告警', async () => {
    const watchdog = new PerfWatchdog({ now: () => 1_000 });
    watchdog.record('rpc', 50);
    watchdog.record('rpc', 60);
    mockedReadSnapshot.mockReturnValue(watchdog.snapshot());

    const result = await readPerfWatchdogSnapshotHandler();

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      throw new Error('期望成功结果');
    }
    const { snapshot } = result;
    expect(snapshot.metrics.rpc.count).toBe(2);
    expect(snapshot.metrics.rpc.p95).toBeGreaterThan(0);
    expect(snapshot.metrics.rpc.limit).toBe(120);
    expect(snapshot.metrics.rpc.exceeded).toBe(false);
    expect(snapshot.metrics.rpc.suppressed).toBe(0);
    expect(snapshot.dimensions).toEqual({});
    expect(snapshot.recentAlerts).toEqual([]);
  });

  it('分维超限后返回告警与冷却期抑制次数', async () => {
    const watchdog = new PerfWatchdog({ now: () => 1_000 });
    watchdog.record('rpc', 90_000, buildRpcPerfDimensions('/common/files/download'));
    watchdog.record('rpc', 95_000, buildRpcPerfDimensions('/common/files/download'));
    mockedReadSnapshot.mockReturnValue(watchdog.snapshot());

    const result = await readPerfWatchdogSnapshotHandler();

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      throw new Error('期望成功结果');
    }
    const dimension = result.snapshot.dimensions[DOWNLOAD_KEY];
    expect(dimension).toBeDefined();
    expect(dimension.exceeded).toBe(true);
    expect(dimension.suppressed).toBeGreaterThanOrEqual(1);
    expect(result.snapshot.recentAlerts).toHaveLength(1);
    expect(result.snapshot.recentAlerts[0].dimension).toBe(DOWNLOAD_KEY);
  });

  it('读取异常时返回明确错误', async () => {
    mockedReadSnapshot.mockImplementation(() => {
      throw new Error('watchdog offline');
    });

    const result = await readPerfWatchdogSnapshotHandler();

    expect(result).toEqual({ status: 'error', message: 'watchdog offline' });
  });

  it('原始采样导出返回窗口内样本', async () => {
    const watchdog = new PerfWatchdog({ now: () => 2_000 });
    watchdog.record('rpc', 50);
    watchdog.record('rpc', 60);
    mockedReadRawSamples.mockReturnValue(watchdog.exportRawSamples());

    const result = await readPerfWatchdogRawSamplesHandler();

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      throw new Error('期望成功结果');
    }
    expect(result.samples.capturedAt).toBe(2_000);
    expect(result.samples.metrics.rpc).toEqual([50, 60]);
  });

  it('原始采样读取异常时返回明确错误', async () => {
    mockedReadRawSamples.mockImplementation(() => {
      throw new Error('samples offline');
    });

    const result = await readPerfWatchdogRawSamplesHandler();

    expect(result).toEqual({ status: 'error', message: 'samples offline' });
  });
});
