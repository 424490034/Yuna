/**
 * @jest-environment node
 */
/**
 * cordisConnectionService 单元测试：路径校验 / 重复注册 / 未挂载降级 /
 * 鉴权器拒绝 / 路由回放 / 注销。
 */
import {
  configureCordisConnectionMount,
  createCordisConnectionService,
  resetCordisConnection,
} from '../cordisConnectionService';

afterEach(() => {
  resetCordisConnection();
});

describe('createCordisConnectionService', () => {
  it('宿主未挂载 HTTP 服务时注册 fail-loud', () => {
    const service = createCordisConnectionService();
    expect(() =>
      service.fetch.register({
        path: '/hello',
        methods: ['GET'],
        fetch: async () => new Response('ok'),
      }),
    ).toThrow('host HTTP server is not mounted');
  });

  it('非绝对路径注册被拒绝', () => {
    configureCordisConnectionMount(() => async () => undefined);
    const service = createCordisConnectionService();
    expect(() =>
      service.fetch.register({
        path: 'hello',
        methods: ['GET'],
        fetch: async () => new Response('ok'),
      }),
    ).toThrow('must be absolute');
  });

  it('路径穿越注册被拒绝', () => {
    configureCordisConnectionMount(() => async () => undefined);
    const service = createCordisConnectionService();
    expect(() =>
      service.fetch.register({
        path: '/a/../b',
        methods: ['GET'],
        fetch: async () => new Response('ok'),
      }),
    ).toThrow('must not traverse');
  });

  it('同路径重复注册 fail-loud', () => {
    configureCordisConnectionMount(() => async () => undefined);
    const service = createCordisConnectionService();
    service.fetch.register({ path: '/dup', methods: ['GET'], fetch: async () => new Response('a') });
    expect(() =>
      service.fetch.register({
        path: '/dup',
        methods: ['GET'],
        fetch: async () => new Response('b'),
      }),
    ).toThrow('already registered');
  });

  it('注册成功后注销可再次注册同路径', async () => {
    configureCordisConnectionMount(() => async () => undefined);
    const service = createCordisConnectionService();
    const dispose = service.fetch.register({
      path: '/re',
      methods: ['GET'],
      fetch: async () => new Response('a'),
    });
    await dispose();
    expect(() =>
      service.fetch.register({
        path: '/re',
        methods: ['GET'],
        fetch: async () => new Response('b'),
      }),
    ).not.toThrow();
  });

  it('处理器经宿主适配后被调用并回写状态与头', async () => {
    let captured: Parameters<Parameters<typeof configureCordisConnectionMount>[0] & object>[0] | undefined;
    configureCordisConnectionMount((route) => {
      captured = route;
      return async () => undefined;
    });
    const service = createCordisConnectionService();
    service.fetch.register({
      path: '/echo',
      methods: ['POST'],
      fetch: async () =>
        new Response('pong', { status: 201, headers: { 'x-tag': 'v1' } }),
    });
    expect(captured).toBeDefined();
    let statusCode = 0;
    let body = '';
    const headers: Record<string, string> = {};
    await captured?.handler(
      {
        method: 'POST',
        url: '/plugin-api/echo',
        headers: { 'content-type': 'text/plain' },
        arrayBuffer: async () => new TextEncoder().encode('ping').buffer as ArrayBuffer,
        text: async () => 'ping',
      },
      {
        status: (code) => {
          statusCode = code;
          return {
            send: (value) => {
              body = String(value);
            },
          };
        },
        setHeader: (name, value) => {
          headers[name.toLowerCase()] = value;
        },
      },
    );
    expect(statusCode).toBe(201);
    expect(body).toBe('pong');
    expect(headers['x-tag']).toBe('v1');
  });

  it('鉴权器拒绝时返回 403 且不调用插件处理器', async () => {
    let captured: Parameters<Parameters<typeof configureCordisConnectionMount>[0] & object>[0] | undefined;
    configureCordisConnectionMount((route) => {
      captured = route;
      return async () => undefined;
    });
    let pluginCalls = 0;
    const service = createCordisConnectionService();
    service.fetch.register({
      path: '/guard',
      methods: ['GET'],
      fetch: async () => {
        pluginCalls += 1;
        return new Response('ok');
      },
    });
    service.authentication.register(() => false);
    let statusCode = 0;
    await captured?.handler(
      { method: 'GET', url: '/plugin-api/guard', headers: {}, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' },
      {
        status: (code) => {
          statusCode = code;
          return { send: () => undefined };
        },
        setHeader: () => undefined,
      },
    );
    expect(statusCode).toBe(403);
    expect(pluginCalls).toBe(0);
  });

  it('鉴权器注销后恢复放行', async () => {
    let captured: Parameters<Parameters<typeof configureCordisConnectionMount>[0] & object>[0] | undefined;
    configureCordisConnectionMount((route) => {
      captured = route;
      return async () => undefined;
    });
    const service = createCordisConnectionService();
    service.fetch.register({ path: '/open', methods: ['GET'], fetch: async () => new Response('ok') });
    const off = service.authentication.register(() => false);
    off();
    let statusCode = 0;
    await captured?.handler(
      { method: 'GET', url: '/plugin-api/open', headers: {}, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' },
      {
        status: (code) => {
          statusCode = code;
          return { send: () => undefined };
        },
        setHeader: () => undefined,
      },
    );
    expect(statusCode).toBe(200);
  });

  it('默认不允许非回环来源', () => {
    const service = createCordisConnectionService();
    expect(service.allowsRemoteAuthorities).toBe(false);
  });

  describe('官方 fence 面（admit / requestRejection）', () => {
    it('回环请求放行：admit 无 rejection 键、requestRejection 返回 undefined', () => {
      const service = createCordisConnectionService();
      for (const remote of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
        const verdict = service.admit({ socket: { remoteAddress: remote } });
        expect('rejection' in verdict).toBe(false);
        expect(service.requestRejection({ socket: { remoteAddress: remote } })).toBeUndefined();
      }
    });

    it('非回环请求拒绝：admit 带 rejection、requestRejection 返回 403', () => {
      const service = createCordisConnectionService();
      const verdict = service.admit({ socket: { remoteAddress: '192.168.1.9' } });
      expect(verdict.rejection).toBeDefined();
      expect(verdict.rejection?.status).toBe(403);
      expect(service.requestRejection({ socket: { remoteAddress: '10.0.0.2' } })?.status).toBe(403);
    });

    it('allowsRemoteAuthorities 时非回环也放行', () => {
      const service = createCordisConnectionService({ allowsRemoteAuthorities: true });
      const verdict = service.admit({ socket: { remoteAddress: '192.168.1.9' } });
      expect('rejection' in verdict).toBe(false);
    });

    it('无 socket 信息的请求按拒绝处理（fail-closed）', () => {
      const service = createCordisConnectionService();
      expect(service.admit({}).rejection).toBeDefined();
      expect(service.admit({ socket: {} }).rejection).toBeDefined();
    });

    it('fence 两形态共存：dsh 生态插件的探测路径全部可用', () => {
      const service = createCordisConnectionService();
      // better-sidebar fence 第一优先 requestRejection，其次 inject 侧 admit，
      // 最后 ctx.connection.admit——三个成员都必须是函数
      expect(typeof service.requestRejection).toBe('function');
      expect(typeof service.admit).toBe('function');
    });

    it('isAuthenticated：回环放行 true、非回环 false、无 socket false、allowsRemoteAuthorities 放行', () => {
      const service = createCordisConnectionService();
      expect(service.isAuthenticated({ socket: { remoteAddress: '127.0.0.1' } })).toBe(true);
      expect(service.isAuthenticated({ socket: { remoteAddress: '::1' } })).toBe(true);
      expect(service.isAuthenticated({ socket: { remoteAddress: '192.168.1.9' } })).toBe(false);
      expect(service.isAuthenticated({})).toBe(false);
      const remoteService = createCordisConnectionService({ allowsRemoteAuthorities: true });
      expect(remoteService.isAuthenticated({ socket: { remoteAddress: '192.168.1.9' } })).toBe(true);
    });
  });
});
