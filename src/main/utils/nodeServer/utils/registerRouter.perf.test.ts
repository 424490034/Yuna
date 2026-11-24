/**
 * RPC 统一分发采样测试：成功写入 rpc 样本、失败不写入、响应结构不变。
 */

import type { Router } from 'express';
import { registerRouter } from './registerRouter';
import { LogicStrategyPattern } from '../router';
import { getPerfWatchdog, resetPerfWatchdog } from '../../aiRuntime/perf/perfWatchdogRuntime';

jest.mock('../consts/router', () => ({
  NodeIPCServerUrl: {
    PerfProbe: '/__perf_probe',
    PerfDownload: '/common/files/download',
    PerfGit: '/ide/git/rpc',
    PerfStream: '/ai/discussion/events',
  },
  RequestRequestEnum: { Get: 'get', Post: 'post' },
  SourceEnum: { Request: 'request' },
}));

jest.mock('../router', () => ({
  LogicStrategyPattern: {},
  NeedCustomPostRequestUrl: {},
}));

jest.mock('../io/index', () => ({ store: {} }));

jest.mock('../mainWindow', () => ({
  __esModule: true,
  default: { mainWindow: null },
}));

jest.mock('../../logger', () => ({
  errorLogger: { error: jest.fn() },
}));

jest.mock('../../ai/errors', () => ({
  redactSensitiveInfo: (message: string) => message,
  isAppError: () => false,
  extractErrorCode: () => 'SERVER_ERROR',
  isAuthError: () => false,
  isToolError: () => false,
}));

jest.mock('../../../../renderer/src/consts/request', () => ({
  Header: { Page: 'x-page', Size: 'x-size', Total: 'x-total' },
}));

/** 路由处理函数形态 */
type RouteHandler = (
  req: { header: (name: string) => string | undefined },
  res: FakeResponse,
) => Promise<void>;

/** 最小响应对象 */
interface FakeResponse {
  headersSent: boolean;
  set: jest.Mock;
  status: jest.Mock;
  json: jest.Mock;
}

/** 捕获注册到伪路由上的处理函数 */
function createRouterCapture(): {
  router: Router;
  handlers: Map<string, RouteHandler>;
} {
  const handlers = new Map<string, RouteHandler>();
  const router = {
    post: (path: string, handler: RouteHandler) => {
      handlers.set(path, handler);
    },
    get: (path: string, handler: RouteHandler) => {
      handlers.set(path, handler);
    },
  };
  return { router: router as unknown as Router, handlers };
}

/** 构造最小响应对象 */
function createResponse(): FakeResponse {
  const res: FakeResponse = {
    headersSent: false,
    set: jest.fn(),
    status: jest.fn(),
    json: jest.fn(),
  };
  res.status.mockReturnValue(res);
  return res;
}

/** 注册并取出指定路径处理函数 */
function registerRoute(path: string): RouteHandler {
  const { router, handlers } = createRouterCapture();
  registerRouter(router);
  const handler = handlers.get(path);
  if (!handler) {
    throw new Error(`探针路由未注册：${path}`);
  }
  return handler;
}

/** 注册并取出默认探针处理函数 */
function registerProbe(): RouteHandler {
  return registerRoute('/__perf_probe');
}

describe('registerRouter RPC 性能采样', () => {
  beforeEach(() => {
    resetPerfWatchdog();
  });

  afterEach(() => {
    resetPerfWatchdog();
    jest.clearAllMocks();
  });

  it('成功分发写入 rpc 样本且响应结构不变', async () => {
    LogicStrategyPattern['/__perf_probe'] = jest.fn(async () => ({ ok: true }));
    const handler = registerProbe();
    const res = createResponse();

    await handler({ header: () => undefined }, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true });
    expect(getPerfWatchdog().getSampleCount('rpc')).toBe(1);
  });

  it('分发失败不写入 rpc 样本并返回错误响应', async () => {
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      LogicStrategyPattern['/__perf_probe'] = jest.fn(async () => {
        throw new Error('rpc boom');
      });
      const handler = registerProbe();
      const res = createResponse();

      await handler({ header: () => undefined }, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(getPerfWatchdog().getSampleCount('rpc')).toBe(0);
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('下载路由只写下载维度，不拉高 rpc 总览', async () => {
    LogicStrategyPattern['/common/files/download'] = jest.fn(async () => ({ ok: true }));
    const handler = registerRoute('/common/files/download');
    const res = createResponse();

    await handler({ header: () => undefined }, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(getPerfWatchdog().getSampleCount('rpc')).toBe(0);
    expect(
      getPerfWatchdog().getDimensionSampleCount('rpc|routeGroup=common|ioClass=download|stream=0'),
    ).toBe(1);
  });

  it('批量 Git 路由只写 Git 维度，不拉高 rpc 总览', async () => {
    LogicStrategyPattern['/ide/git/rpc'] = jest.fn(async () => ({ ok: true }));
    const handler = registerRoute('/ide/git/rpc');
    const res = createResponse();

    await handler({ header: () => undefined }, res);

    expect(getPerfWatchdog().getSampleCount('rpc')).toBe(0);
    expect(getPerfWatchdog().getDimensionSampleCount('rpc|routeGroup=ide|ioClass=git|stream=0')).toBe(
      1,
    );
  });

  it('流式路由计入总览并标记流式维度', async () => {
    LogicStrategyPattern['/ai/discussion/events'] = jest.fn(async () => ({ ok: true }));
    const handler = registerRoute('/ai/discussion/events');
    const res = createResponse();

    await handler({ header: () => undefined }, res);

    expect(getPerfWatchdog().getSampleCount('rpc')).toBe(1);
    expect(
      getPerfWatchdog().getDimensionSampleCount('rpc|routeGroup=ai|ioClass=normal|stream=1'),
    ).toBe(1);
  });
});
