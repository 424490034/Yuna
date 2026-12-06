/**
 * @jest-environment node
 */
/**
 * cordisPluginRouteProxy 用例：前缀命中、origin 未就绪放行、目标地址与请求体转发。
 */
import http from 'node:http';
import { EventEmitter } from 'node:events';

import { createCordisPluginRouteProxy } from '../cordisPluginRouteProxy';
import {
  getCordisWebServerOrigin,
  setCordisWebServerOrigin,
} from '../cordisWebServerOrigin';
import {
  resetCordisWebServerRoutes,
  setCordisWebServerRoutes,
} from '../services/cordisWebServerRoutes';
import type { Request, Response } from 'express';

jest.mock('node:http');

/** 构造 http.request 的可捕获桩（返回值可 emit 响应事件） */
const requestCalls: Array<{ options: http.RequestOptions; chunk?: string }> = [];
let fakeProxyRes: EventEmitter & { pipe?: (dest: unknown) => void };

beforeEach(() => {
  requestCalls.length = 0;
  (http.request as jest.Mock).mockImplementation(
    (options: http.RequestOptions, callback?: (res: unknown) => void) => {
      const req = new EventEmitter() as EventEmitter & {
        end: (chunk?: string) => void;
        destroy: () => void;
      };
      let endChunk: string | undefined;
      req.end = (chunk?: string) => {
        endChunk = chunk;
        requestCalls.push({ options, chunk: endChunk });
        if (callback) {
          callback(fakeProxyRes);
        }
      };
      req.destroy = () => undefined;
      return req;
    },
  );
  fakeProxyRes = new EventEmitter() as EventEmitter & { pipe?: (dest: unknown) => void };
  fakeProxyRes.pipe = () => undefined;
});

afterEach(() => {
  setCordisWebServerOrigin(null);
  resetCordisWebServerRoutes();
  (http.request as jest.Mock).mockReset();
});

/** 构造最小 req/res 桩 */
function makePair(path: string, body?: Record<string, unknown>, contentType?: string) {
  const req = {
    method: body ? 'POST' : 'GET',
    path,
    originalUrl: `${path}?q=1`,
    url: `${path}?q=1`,
    headers: { 'content-type': contentType ?? 'application/json', host: '127.0.0.1:3001' },
    body: body ?? {},
    on: () => undefined,
    pipe: () => undefined,
  } as unknown as Request;
  let nextCalled = false;
  let status: number | null = null;
  const res = {
    writeHead: () => undefined,
    on: () => undefined,
    destroy: () => undefined,
    status: (code: number) => {
      status = code;
      return res;
    },
    json: () => undefined,
    headersSent: false,
  } as unknown as Response & { headersSent: boolean };
  return {
    req,
    res,
    nextCalled: () => nextCalled,
    statusOf: () => status,
    next: () => {
      nextCalled = true;
    },
  };
}

describe('createCordisPluginRouteProxy', () => {
  it('非插件路径直接放行', () => {
    const middleware = createCordisPluginRouteProxy();
    setCordisWebServerOrigin('http://127.0.0.1:40001');
    const pair = makePair('/api/ide/plugin/rpc');
    middleware(pair.req, pair.res, pair.next);
    expect(pair.nextCalled()).toBe(true);
    expect(requestCalls).toHaveLength(0);
  });

  it('origin 未就绪时插件路径也放行', () => {
    expect(getCordisWebServerOrigin()).toBeNull();
    const middleware = createCordisPluginRouteProxy();
    // info 插件自定义前缀来自 webServer 运行时注册（本用例登记 dsh-pet 的路由首段）
    setCordisWebServerRoutes({ exact: new Map([['/dsh-pet-7340/state', {}]]), prefixes: new Map() });
    const pair = makePair('/dsh-pet-7340/state');
    middleware(pair.req, pair.res, pair.next);
    expect(pair.nextCalled()).toBe(true);
  });

  it('命中前缀的请求反代到 webServer origin（path 带查询串）', () => {
    const middleware = createCordisPluginRouteProxy();
    setCordisWebServerOrigin('http://127.0.0.1:40001');
    // info 插件自定义前缀由 webServer 路由表驱动（消除插件名单：dsh-pet 注册即覆盖）
    setCordisWebServerRoutes({ exact: new Map([['/dsh-pet-7340/state', {}]]), prefixes: new Map([['/other-plugin', {}]]) });
    const pair = makePair('/dsh-pet-7340/state');
    middleware(pair.req, pair.res, pair.next);
    expect(pair.nextCalled()).toBe(false);
    expect(requestCalls).toHaveLength(1);
    const options = requestCalls[0]?.options;
    expect(options?.host).toBe('127.0.0.1');
    expect(Number(options?.port)).toBe(40001);
    expect(options?.path).toBe('/dsh-pet-7340/state?q=1');
    expect(options?.method).toBe('GET');
  });

  it('webServer 未登记前缀的路径直接放行', () => {
    const middleware = createCordisPluginRouteProxy();
    setCordisWebServerOrigin('http://127.0.0.1:40001');
    const pair = makePair('/dsh-pet-7340/state');
    middleware(pair.req, pair.res, pair.next);
    expect(pair.nextCalled()).toBe(true);
    expect(requestCalls).toHaveLength(0);
  });

  it('/plugins 前缀同样命中且 JSON 请求体重新序列化转发', () => {
    const middleware = createCordisPluginRouteProxy();
    setCordisWebServerOrigin('http://127.0.0.1:40001');
    const pair = makePair('/plugins/dsh-connect-workbuddy/usage', { usage: 1 });
    middleware(pair.req, pair.res, pair.next);
    expect(requestCalls).toHaveLength(1);
    expect(JSON.parse(requestCalls[0]?.chunk ?? '{}')).toEqual({ usage: 1 });
    const headers = requestCalls[0]?.options.headers as Record<string, unknown> | undefined;
    expect(headers?.['content-length']).toBe(
      Buffer.byteLength(JSON.stringify({ usage: 1 })).toString(),
    );
  });

  it('dev 子路径下的插件路由命中并重写到路由段起转发', () => {
    const middleware = createCordisPluginRouteProxy();
    setCordisWebServerOrigin('http://127.0.0.1:40001');
    setCordisWebServerRoutes({ prefixes: new Map([['/dsh-pet-7340', {}]]), exact: new Map() });
    // info 官方客户端把路由算死在「页面 baseURI 前缀 + 路由段」：dev 页面在 /packages/ide/ 下
    const pair = makePair('/packages/ide/dsh-pet-7340/config');
    middleware(pair.req, pair.res, pair.next);
    expect(pair.nextCalled()).toBe(false);
    expect(requestCalls).toHaveLength(1);
    expect(requestCalls[0]?.options.path).toBe('/dsh-pet-7340/config?q=1');
  });

  it('子路径命中但无查询串时也按路由段重写', () => {
    const middleware = createCordisPluginRouteProxy();
    setCordisWebServerOrigin('http://127.0.0.1:40001');
    setCordisWebServerRoutes({ prefixes: new Map([['/plugins', {}]]), exact: new Map() });
    const pair = makePair('/packages/ide/plugins/foo/state');
    (pair.req as unknown as { originalUrl: string }).originalUrl = '/packages/ide/plugins/foo/state';
    (pair.req as unknown as { url: string }).url = '/packages/ide/plugins/foo/state';
    middleware(pair.req, pair.res, pair.next);
    expect(requestCalls).toHaveLength(1);
    expect(requestCalls[0]?.options.path).toBe('/plugins/foo/state');
  });
});

