/**
 * @jest-environment node
 */
// info 中继 pageShot 字节预算测试：PNG 超限后切 JPEG，再按布局视口缩小

import { loadWorker } from './helpers/browserRelaySandbox';

/** CDP 命令记录 */
interface SendCall {
  /** 命令名 */
  method: string;
  /** 命令参数 */
  params?: Record<string, unknown>;
}

/**
 * 替换沙箱调试器命令实现
 * @param sandbox 沙箱
 * @param handler 命令处理函数
 */
function stubDebugger(
  sandbox: ReturnType<typeof loadWorker>['sandbox'],
  handler: (call: SendCall) => Promise<unknown>,
): SendCall[] {
  const calls: SendCall[] = [];
  const debuggerApi = sandbox.chrome.debugger as {
    sendCommand: (
      target: unknown,
      method: string,
      params?: Record<string, unknown>,
    ) => Promise<unknown>;
  };
  debuggerApi.sendCommand = async (_target, method, params) => {
    const call = { method, params };
    calls.push(call);
    return await handler(call);
  };
  return calls;
}

describe('relay pageShot 字节预算', () => {
  it('PNG 超字节上限后切换到 JPEG', async () => {
    const { sandbox } = loadWorker();
    const calls = stubDebugger(sandbox, async (call) => {
      if (call.method === 'Page.captureScreenshot') {
        return call.params?.format === 'jpeg'
          ? { data: 'A'.repeat(200) }
          : { data: 'A'.repeat(8_000_000) };
      }
      return {};
    });
    const shot = await sandbox.YunaRelay.pageShot.capturePageShot(sandbox.chrome, {
      url: 'https://shot.example',
      maxBytes: 500,
    });
    expect(shot.mimeType).toBe('image/jpeg');
    expect(shot.data).toBe('A'.repeat(200));
    expect(calls.filter((call) => call.method === 'Page.getLayoutMetrics')).toHaveLength(0);
    expect(
      calls
        .filter((call) => call.method === 'Page.captureScreenshot')
        .map((call) => call.params?.format),
    ).toEqual(['png', 'jpeg']);
  });

  it('JPEG 仍超限时按布局视口缩小并返回缩略图', async () => {
    const { sandbox } = loadWorker();
    const calls = stubDebugger(sandbox, async (call) => {
      if (call.method === 'Page.captureScreenshot') {
        const clip = call.params?.clip as { scale?: number } | undefined;
        if (clip) {
          return { data: 'A'.repeat(100) };
        }
        if (call.params?.format === 'jpeg') {
          return { data: 'A'.repeat(10_000) };
        }
        return { data: 'A'.repeat(8_000_000) };
      }
      if (call.method === 'Page.getLayoutMetrics') {
        return { cssLayoutViewport: { clientWidth: 2000, clientHeight: 1000 } };
      }
      return {};
    });
    const shot = await sandbox.YunaRelay.pageShot.capturePageShot(sandbox.chrome, {
      url: 'https://shot.example',
      maxBytes: 500,
    });
    expect(shot.mimeType).toBe('image/jpeg');
    expect(shot.data).toBe('A'.repeat(100));
    const metricsCall = calls.find((call) => call.method === 'Page.getLayoutMetrics');
    expect(metricsCall).toBeDefined();
    const clipped = calls.find(
      (call) =>
        call.method === 'Page.captureScreenshot' &&
        (call.params?.clip as { scale?: number } | undefined) !== undefined,
    );
    expect((clipped?.params?.clip as { scale?: number } | undefined)?.scale).toBeCloseTo(0.64, 5);
  });
});
