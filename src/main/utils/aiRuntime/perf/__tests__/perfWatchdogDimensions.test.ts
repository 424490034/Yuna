/**
 * 看门狗维度测试：维度拆分、总览保留/排除、维度阈值覆盖、冷却隔离、有界上限与重置。
 */

import {
  buildIndexPerfDimensions,
  buildLspPerfDimensions,
  buildRpcPerfDimensions,
} from '../perfDimensions';
import { PerfWatchdog, type PerfAlert } from '../perfWatchdogCore';

/** 构造可变时钟 */
function createClock(start = 0): { now: () => number; advance: (ms: number) => void } {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

/** 下载维度键 */
const DOWNLOAD_KEY = 'rpc|routeGroup=common|ioClass=download|stream=0';

/** Git 维度键 */
const GIT_KEY = 'rpc|routeGroup=ide|ioClass=git|stream=0';

/** 普通交互维度键 */
const NORMAL_KEY = 'rpc|routeGroup=ai|ioClass=normal|stream=0';

describe('RPC 维度拆分与总览保留', () => {
  it('下载样本只落维度窗口，普通交互保留在总览', () => {
    const watchdog = new PerfWatchdog({ thresholds: { rpc: { limit: 120, mode: 'p95' } } });
    watchdog.record('rpc', 50, buildRpcPerfDimensions('/ai/sessions/list'));
    watchdog.record('rpc', 5_000, buildRpcPerfDimensions('/common/files/download'));

    expect(watchdog.getSampleCount('rpc')).toBe(1);
    expect(watchdog.getDimensionSampleCount(NORMAL_KEY)).toBe(1);
    expect(watchdog.getDimensionSampleCount(DOWNLOAD_KEY)).toBe(1);
  });

  it('下载与批量 Git 不拉高总览 P95', () => {
    const watchdog = new PerfWatchdog({ thresholds: { rpc: { limit: 120, mode: 'p95' } } });
    for (let index = 0; index < 10; index += 1) {
      watchdog.record('rpc', 50, buildRpcPerfDimensions('/ai/sessions/list'));
    }
    watchdog.record('rpc', 90_000, buildRpcPerfDimensions('/common/files/download'));
    watchdog.record('rpc', 88_000, buildRpcPerfDimensions('/ide/git/rpc'));

    expect(watchdog.evaluate('rpc').p95).toBe(50);
    expect(watchdog.getDimensionSampleCount(DOWNLOAD_KEY)).toBe(1);
    expect(watchdog.getDimensionSampleCount(GIT_KEY)).toBe(1);
  });

  it('流式路由仍计入总览并额外落流式维度', () => {
    const watchdog = new PerfWatchdog();
    watchdog.record('rpc', 30, buildRpcPerfDimensions('/ai/discussion/events'));

    expect(watchdog.getSampleCount('rpc')).toBe(1);
    expect(watchdog.getDimensionSampleCount('rpc|routeGroup=ai|ioClass=normal|stream=1')).toBe(1);
  });
});

describe('LSP 与索引维度分桶', () => {
  it('LSP 按 server/操作/根规模拆分且保留总览', () => {
    const watchdog = new PerfWatchdog();
    watchdog.record(
      'lsp',
      20,
      buildLspPerfDimensions({
        serverId: 'plugin:yuna-builtin:typescript',
        method: 'textDocument/hover',
        rootScale: 'small',
      }),
    );
    watchdog.record(
      'lsp',
      40,
      buildLspPerfDimensions({
        serverId: 'plugin:yuna-builtin:typescript',
        method: 'textDocument/references',
        rootScale: 'small',
      }),
    );

    expect(watchdog.getSampleCount('lsp')).toBe(2);
    expect(
      watchdog.getDimensionSampleCount('lsp|server=typescript|operation=hover|rootScale=small'),
    ).toBe(1);
    expect(
      watchdog.getDimensionSampleCount('lsp|server=typescript|operation=references|rootScale=small'),
    ).toBe(1);
  });

  it('索引按根规模拆分且保留总览', () => {
    const watchdog = new PerfWatchdog();
    watchdog.record('index', 100, buildIndexPerfDimensions(10));
    watchdog.record('index', 200, buildIndexPerfDimensions(20_000));

    expect(watchdog.getSampleCount('index')).toBe(2);
    expect(watchdog.getDimensionSampleCount('index|rootScale=small')).toBe(1);
    expect(watchdog.getDimensionSampleCount('index|rootScale=large')).toBe(1);
  });

  it('大根索引维度按默认放宽阈值判定', () => {
    const watchdog = new PerfWatchdog();
    const evaluation = watchdog.record('index', 4_000, buildIndexPerfDimensions(20_000));
    expect(evaluation.metric).toBe('index');
    const dimension = watchdog.evaluateDimension('index|rootScale=large');
    expect(dimension?.exceeded).toBe(false);
    expect(dimension?.limit).toBeGreaterThan(4_000);
  });
});

describe('维度阈值配置与冷却', () => {
  it('维度阈值可覆盖且不影响总览阈值', () => {
    const alerts: PerfAlert[] = [];
    const watchdog = new PerfWatchdog({
      thresholds: { rpc: { limit: 120, mode: 'p95' } },
      dimensionThresholds: { [DOWNLOAD_KEY]: { limit: 10 } },
      onAlert: (alert) => alerts.push(alert),
    });

    const dimension = watchdog.record(
      'rpc',
      20,
      buildRpcPerfDimensions('/common/files/download'),
    );
    expect(dimension.exceeded).toBe(false);
    expect(watchdog.evaluate('rpc').exceeded).toBe(false);
    expect(watchdog.evaluateDimension(DOWNLOAD_KEY)?.exceeded).toBe(true);
    expect(watchdog.evaluateDimension(DOWNLOAD_KEY)?.limit).toBe(10);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].dimension).toBe(DOWNLOAD_KEY);
  });

  it('维度告警冷却独立于总览并记录抑制次数', () => {
    const clock = createClock();
    const alerts: PerfAlert[] = [];
    const watchdog = new PerfWatchdog({
      now: clock.now,
      cooldownMs: 1_000,
      thresholds: { rpc: { limit: 120, mode: 'p95' } },
      dimensionThresholds: { [DOWNLOAD_KEY]: { limit: 100 } },
      onAlert: (alert) => alerts.push(alert),
    });
    const download = buildRpcPerfDimensions('/common/files/download');

    watchdog.record('rpc', 200, download);
    clock.advance(200);
    watchdog.record('rpc', 200, download);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].suppressed).toBe(0);

    clock.advance(1_100);
    watchdog.record('rpc', 200, download);
    expect(alerts).toHaveLength(2);
    expect(alerts[1].suppressed).toBe(1);
    expect(alerts[1].dimension).toBe(DOWNLOAD_KEY);
  });
});

describe('维度有界性', () => {
  it('未知路由折叠为同一 other 维度，不产生高基数', () => {
    const watchdog = new PerfWatchdog();
    for (let index = 0; index < 20; index += 1) {
      watchdog.record('rpc', 10, buildRpcPerfDimensions(`/zoo-${index}/handler`));
    }
    expect(watchdog.getDimensionWindowCount()).toBe(1);
    expect(watchdog.getDimensionSampleCount('rpc|routeGroup=other|ioClass=normal|stream=0')).toBe(
      20,
    );
  });

  it('维度窗口上限兜底，超限只保留总览', () => {
    const watchdog = new PerfWatchdog({ maxDimensionWindows: 1 });
    watchdog.record('rpc', 10, buildRpcPerfDimensions('/ai/sessions/list'));
    watchdog.record('rpc', 10, buildRpcPerfDimensions('/ide/git/rpc'));

    expect(watchdog.getDimensionWindowCount()).toBe(1);
    expect(watchdog.getDimensionSampleCount(GIT_KEY)).toBe(0);
  });

  it('快照同时暴露总览与维度指标且标签有界', () => {
    const watchdog = new PerfWatchdog();
    watchdog.record('rpc', 50, buildRpcPerfDimensions('/common/files/download'));
    watchdog.record('lsp', 30, buildLspPerfDimensions({
      serverId: 'plugin:yuna-builtin:typescript',
      method: 'textDocument/hover',
      rootScale: 'small',
    }));

    const snapshot = watchdog.snapshot();
    expect(snapshot.metrics.rpc.metric).toBe('rpc');
    expect(snapshot.dimensions[DOWNLOAD_KEY].labels).toEqual({
      routeGroup: 'common',
      ioClass: 'download',
      stream: false,
    });
    expect(
      snapshot.dimensions['lsp|server=typescript|operation=hover|rootScale=small'].metric,
    ).toBe('lsp');
  });

  it('resetMetrics 清空维度窗口与冷却状态', () => {
    const clock = createClock();
    const alerts: PerfAlert[] = [];
    const watchdog = new PerfWatchdog({
      now: clock.now,
      cooldownMs: 1_000,
      thresholds: { rpc: { limit: 120, mode: 'p95' } },
      dimensionThresholds: { [DOWNLOAD_KEY]: { limit: 100 } },
      onAlert: (alert) => alerts.push(alert),
    });
    const download = buildRpcPerfDimensions('/common/files/download');
    watchdog.record('rpc', 200, download);
    watchdog.resetMetrics();

    expect(watchdog.getDimensionWindowCount()).toBe(0);
    expect(watchdog.getSampleCount('rpc')).toBe(0);
    watchdog.record('rpc', 200, download);
    expect(alerts).toHaveLength(2);
  });
});
