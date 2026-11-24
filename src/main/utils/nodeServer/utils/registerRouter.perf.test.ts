/**
 * RPC 统一分发采样测试：成功写入 rpc 样本、失败不写入、响应结构不变。
 */

import type { Router } from 'express';
import { registerRouter } from './registerRouter';
import { LogicStrategyPattern } from '../router';
import { getPerfWatchdog, resetPerfWatchdog } from '../../aiRuntime/perf/perfWatchdogRuntime';

jest.mock('../consts/router', () => ({
  NodeIPCServerUrl: { PerfProbe: '/__perf_probe' },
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

/** 注册并取出探针处理函数 */
function registerProbe(): RouteHandler {
  const { router, handlers } = createRouterCapture();
  registerRouter(router);
  const handler = handlers.get('/__perf_probe');
  if (!handler) {
    throw new Error('探针路由未注册');
  }
  return handler;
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
});
