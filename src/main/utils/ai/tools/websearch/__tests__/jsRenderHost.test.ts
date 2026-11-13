/**
 * JS 渲染宿主测试 — 无 Electron 会话时渲染槽位必须释放（无真实浏览器）
 * @jest-environment node
 */
jest.mock('electron', () => ({
  BrowserWindow: class {},
  session: undefined,
}));

import { getActiveRenderCount, renderHtmlWithBrowser } from '../jsRenderHost';

// 构造渲染请求
function makeRequest(url = 'https://example.com/search'): { url: string; timeoutMs: number } {
  return { url, timeoutMs: 1000 };
}

describe('renderHtmlWithBrowser 渲染槽位', () => {
  // 备份测试工作进程标记
  const workerId = process.env.JEST_WORKER_ID;

  beforeEach(() => {
    // 关闭测试短路，进入真实槽位路径
    delete process.env.JEST_WORKER_ID;
  });

  afterEach(() => {
    // 还原测试工作进程标记
    if (workerId === undefined) {
      delete process.env.JEST_WORKER_ID;
    } else {
      process.env.JEST_WORKER_ID = workerId;
    }
  });

  it('无 Electron 会话时连续两次调用均完成且槽位归零', async () => {
    await expect(renderHtmlWithBrowser(makeRequest())).resolves.toBeNull();
    await expect(renderHtmlWithBrowser(makeRequest())).resolves.toBeNull();
    expect(getActiveRenderCount()).toBe(0);
  });

  it('测试环境短路时直接返回 null', async () => {
    process.env.JEST_WORKER_ID = '1';
    await expect(renderHtmlWithBrowser(makeRequest())).resolves.toBeNull();
    expect(getActiveRenderCount()).toBe(0);
  });
});
