/** 浏览器指标单测：总数为分类之和、快速失败单列、耗时窗口有界。 */
import {
  BROWSER_METRICS_LIMIT,
  readBrowserCommandMetrics,
  recordBrowserCommandMetric,
  resetBrowserCommandMetrics,
} from '../browserMetricsCore';

describe('browserMetricsCore', () => {
  beforeEach(() => {
    resetBrowserCommandMetrics();
  });

  it('按结果分类汇总并单列快速失败', () => {
    recordBrowserCommandMetric({ type: 'readPage', ok: true, durationMs: 100 });
    recordBrowserCommandMetric({
      type: 'screenshotPage',
      ok: false,
      errorCode: 'unresponsive',
      durationMs: 3000,
    });
    recordBrowserCommandMetric({
      type: 'clickElement',
      ok: false,
      errorCode: 'busy',
      durationMs: 20,
    });
    recordBrowserCommandMetric({
      type: 'navigate',
      ok: false,
      errorCode: 'command-timeout',
      durationMs: 20000,
    });
    const metrics = readBrowserCommandMetrics();
    expect(metrics.total).toBe(4);
    expect(metrics.ok).toBe(1);
    expect(metrics.failed).toBe(3);
    expect(metrics.fastFail).toBe(2);
    expect(metrics.byError).toEqual({ unresponsive: 1, busy: 1, 'command-timeout': 1 });
    expect(metrics.durationP50Ms).toBe(100);
    expect(metrics.durationP95Ms).toBe(20000);
  });

  it('窗口只保留最近样本，非法耗时归零', () => {
    for (let index = 0; index < BROWSER_METRICS_LIMIT + 5; index += 1) {
      recordBrowserCommandMetric({
        type: 'getActiveTab',
        ok: true,
        durationMs: Number.NaN,
      });
    }
    const metrics = readBrowserCommandMetrics();
    expect(metrics.total).toBe(BROWSER_METRICS_LIMIT);
    expect(metrics.durationP50Ms).toBe(0);
  });
});
