/**
 * RPC 统一错误日志上下文测试：
 * - 未识别异�?/ 非 Error 抛出也记录原始原因，不再被默认「服务异常」掩盖；
 * - 错误日志携带 route / method / thread 上下文，便于按请求定位。
 */

import type { Router } from 'express';
import { registerRouter } from './registerRouter';
import { LogicStrategyPattern } from '../router';
import { errorLogger } from '../../logger';

jest.mock('../consts/router', () => ({
  NodeIPCServerUrl: {
    Probe: '/__error_probe',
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
  req: { header: (name: string) => string | undefined; body?: unknown },
  res: FakeResponse,
) => Promise<void>;

/** 最小响应对象 */
interface FakeResponse {
  headersSent: boolean;
  set: jest.Mock;
  status: jest.Mock;
  json: jest.Mock;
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

/** 注册并取出探针路由处理函数 */
function registerProbe(): RouteHandler {
  const handlers = new Map<string, RouteHandler>();
  const router = {
    post: (path: string, handler: RouteHandler) => {
      handlers.set(path, handler);
    },
    get: (path: string, handler: RouteHandler) => {
      handlers.set(path, handler);
    },
  };
  registerRouter(router as unknown as Router);
  const handler = handlers.get('/__error_probe');
  if (!handler) {
    throw new Error('探针路由未注册');
  }
  return handler;
}

/** 全部错误日志拼接文本 */
function joinedErrorLogs(): string {
  const calls = (errorLogger.error as unknown as jest.Mock).mock.calls as unknown[][];
  return calls.map((call) => call.map((part) => String(part)).join(' ')).join('\n');
}

describe('registerRouter 错误日志上下文', () => {
  beforeEach(() => {
    (errorLogger.error as unknown as jest.Mock).mockClear();
  });

  it('Error 抛出时日志包含路由、方法与线程上下文', async () => {
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      LogicStrategyPattern['/__error_probe'] = jest.fn(async () => {
        throw new Error('probe rpc boom');
      });
      const handler = registerProbe();
      const res = createResponse();

      await handler(
        {
          header: () => undefined,
          body: { action: 'chat:abort', args: [{ threadId: 'thread-ctx-1' }] },
        },
        res,
      );

      expect(res.status).toHaveBeenCalledWith(500);
      const logs = joinedErrorLogs();
      expect(logs).toContain('probe rpc boom');
      expect(logs).toContain('route=/__error_probe');
      expect(logs).toContain('method=post');
      expect(logs).toContain('thread=thread-ctx-1');
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('抛出字符串/普通对象时同样记录原始信息与路由上下文', async () => {
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      LogicStrategyPattern['/__error_probe'] = jest.fn(async () => {
        throw 'plain-string-boom';
      });
      const handler = registerProbe();
      const res = createResponse();

      await handler({ header: () => undefined }, res);

      expect(res.status).toHaveBeenCalledWith(500);
      const logs = joinedErrorLogs();
      expect(logs).toContain('plain-string-boom');
      expect(logs).toContain('route=/__error_probe');
    } finally {
      consoleSpy.mockRestore();
    }
  });
});
