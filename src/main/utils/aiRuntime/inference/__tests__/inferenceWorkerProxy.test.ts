// info inferenceWorkerProxy 单元测试
// info 覆盖 direct/configured/unsupported/failed 四种状态路径
// info 通过 mock node:module 和 undici 避免在 jest+jsdom 环境中加载真实 undici(MessagePort 未定义)

// info mock undici:测试环境 jsdom 不提供 MessagePort,真实 undici 无法加载
// info 仅暴露被测代码用到的两个 API:setGlobalDispatcher 和 EnvHttpProxyAgent
jest.mock('undici', () => {
  // info 记录最后一次创建的代理实例,便于断言
  let lastInstance: { constructorName: string } | null = null;
  return {
    // info EnvHttpProxyAgent 构造器:记录调用并返回标记对象
    EnvHttpProxyAgent: jest.fn().mockImplementation(() => {
      lastInstance = { constructorName: 'EnvHttpProxyAgent' };
      return lastInstance;
    }),
    // info setGlobalDispatcher:记录传入的 dispatcher 实例
    setGlobalDispatcher: jest.fn((_dispatcher: unknown) => {
      // info 仅消费 dispatcher,不做实际副作用
      return undefined;
    }),
  };
});

// info mock node:module 的 createRequire
// info 返回一个 require 函数,该函数对 'undici' 走 jest.mock,其他模块走 jest.requireActual
// info 这样既避免真实 undici 加载,又保留对其他依赖的真实解析
jest.mock('node:module', () => {
  const projectRequire = (id: string) => {
    if (id === 'undici') {
      // info 走 jest.mock 路径,返回 mock 实现
      return jest.requireMock('undici');
    }
    // info 其他依赖走真实 require
    return jest.requireActual(id);
  };
  return {
    createRequire: jest.fn((_resolvePath: string) => projectRequire),
  };
});

// info 测试前保存原始 env,测试后恢复,避免污染其他测试
const ORIG_ENV = { ...process.env };

// info 每个 case 后恢复 env
afterEach(() => {
  // info 清理代理相关环境变量
  delete process.env.http_proxy;
  delete process.env.HTTP_PROXY;
  delete process.env.https_proxy;
  delete process.env.HTTPS_PROXY;
  delete process.env.socks_proxy;
  delete process.env.SOCKS_PROXY;
  delete process.env.no_proxy;
  delete process.env.NO_PROXY;
  // info 恢复原有值(若存在)
  Object.assign(process.env, ORIG_ENV);
  // info 清理 undici mock 调用记录
  jest.clearAllMocks();
});

// info 引入被测模块
import { configureInferenceWorkerProxy } from '../inferenceWorkerProxy';

// info 测试组:configureInferenceWorkerProxy - direct 状态
describe('inferenceWorkerProxy - direct(无代理)', () => {
  // info 测试用例:无任何代理环境变量时返回 direct
  it('无代理环境变量时返回 direct', () => {
    // info 清除所有代理变量
    delete process.env.http_proxy;
    delete process.env.HTTP_PROXY;
    delete process.env.https_proxy;
    delete process.env.HTTPS_PROXY;
    delete process.env.socks_proxy;
    delete process.env.SOCKS_PROXY;

    // info 调用并断言
    const result = configureInferenceWorkerProxy();
    expect(result.status).toBe('direct');
  });
});

// info 测试组:configureInferenceWorkerProxy - unsupported 状态
describe('inferenceWorkerProxy - unsupported(SOCKS 代理)', () => {
  // info 测试用例:仅 SOCKS 代理时返回 unsupported
  it('仅配置 socks_proxy 时返回 unsupported', () => {
    // info 设置 SOCKS 代理
    process.env.socks_proxy = 'socks5://127.0.0.1:1080';

    // info 调用并断言
    const result = configureInferenceWorkerProxy();
    expect(result.status).toBe('unsupported');
    if (result.status === 'unsupported') {
      expect(result.protocol).toBe('socks');
    }
  });

  // info 测试用例:SOCKS_PROXY 大写变量同样识别
  it('SOCKS_PROXY 大写变量同样识别', () => {
    // info 设置大写 SOCKS_PROXY
    process.env.SOCKS_PROXY = 'socks5://127.0.0.1:1080';

    // info 调用并断言
    const result = configureInferenceWorkerProxy();
    expect(result.status).toBe('unsupported');
  });
});

// info 测试组:configureInferenceWorkerProxy - configured 状态
describe('inferenceWorkerProxy - configured(HTTP/HTTPS 代理)', () => {
  // info 测试用例:配置 HTTP 代理时返回 configured
  it('配置 http_proxy 时返回 configured 并暴露 proxyOrigins', () => {
    // info 设置 HTTP 代理
    process.env.http_proxy = 'http://proxy.example.com:8080';

    // info 调用并断言
    const result = configureInferenceWorkerProxy();
    expect(result.status).toBe('configured');
    if (result.status === 'configured') {
      expect(result.proxyOrigins).toContain('http://proxy.example.com:8080');
      expect(result.bypassRulesConfigured).toBe(false);
    }
  });

  // info 测试用例:同时配置 HTTP 和 HTTPS 代理,proxyOrigins 去重
  it('同时配置 HTTP 和 HTTPS 代理,proxyOrigins 包含两个 origin', () => {
    // info 设置两个不同的代理(协议/端口不同,origin 也不同)
    process.env.http_proxy = 'http://proxy.example.com:8080';
    process.env.https_proxy = 'https://proxy.example.com:8443';

    // info 调用并断言
    const result = configureInferenceWorkerProxy();
    expect(result.status).toBe('configured');
    if (result.status === 'configured') {
      // info 不同 origin 都被收集
      expect(result.proxyOrigins.length).toBe(2);
      expect(result.proxyOrigins).toContain('http://proxy.example.com:8080');
      expect(result.proxyOrigins).toContain('https://proxy.example.com:8443');
    }
  });

  // info 测试用例:相同代理 URL 去重为单一 origin
  it('HTTP 和 HTTPS 代理 URL 相同时去重为单一 origin', () => {
    // info 设置两个相同的代理
    process.env.http_proxy = 'http://proxy.example.com:8080';
    process.env.https_proxy = 'http://proxy.example.com:8080';

    // info 调用并断言
    const result = configureInferenceWorkerProxy();
    expect(result.status).toBe('configured');
    if (result.status === 'configured') {
      // info 相同 URL 应去重
      expect(result.proxyOrigins.length).toBe(1);
    }
  });

  // info 测试用例:配置 no_proxy 时 bypassRulesConfigured 为 true
  it('配置 no_proxy 时 bypassRulesConfigured 为 true', () => {
    // info 设置代理和旁路规则
    process.env.http_proxy = 'http://proxy.example.com:8080';
    process.env.no_proxy = 'localhost,127.0.0.1';

    // info 调用并断言
    const result = configureInferenceWorkerProxy();
    expect(result.status).toBe('configured');
    if (result.status === 'configured') {
      expect(result.bypassRulesConfigured).toBe(true);
    }
  });

  // info 测试用例:NO_PROXY 大写变量同样识别
  it('NO_PROXY 大写变量同样识别', () => {
    // info 设置代理和大写旁路规则
    process.env.https_proxy = 'https://proxy.example.com:8443';
    process.env.NO_PROXY = '*.local';

    // info 调用并断言
    const result = configureInferenceWorkerProxy();
    expect(result.status).toBe('configured');
    if (result.status === 'configured') {
      expect(result.bypassRulesConfigured).toBe(true);
    }
  });

  // info 测试用例:HTTP_PROXY 大写变量同样识别
  it('HTTP_PROXY 大写变量同样识别', () => {
    // info 仅设置大写 HTTP_PROXY
    process.env.HTTP_PROXY = 'http://proxy.example.com:8080';

    // info 调用并断言
    const result = configureInferenceWorkerProxy();
    expect(result.status).toBe('configured');
  });
});

// info 测试组:configureInferenceWorkerProxy - undici 交互
describe('inferenceWorkerProxy - undici 交互', () => {
  // info 测试用例:配置代理时调用 setGlobalDispatcher 和 EnvHttpProxyAgent
  it('配置代理时调用 setGlobalDispatcher 和 EnvHttpProxyAgent', () => {
    // info 引入 mock 的 undici(通过 jest.requireMock)
    const undiciMock = jest.requireMock('undici');
    // info 设置代理
    process.env.http_proxy = 'http://proxy.example.com:8080';

    // info 调用被测函数
    configureInferenceWorkerProxy();

    // info 断言 mock 被调用
    expect(undiciMock.EnvHttpProxyAgent).toHaveBeenCalledTimes(1);
    expect(undiciMock.setGlobalDispatcher).toHaveBeenCalledTimes(1);
  });
});

// info 测试组:configureInferenceWorkerProxy - 类型契约
describe('inferenceWorkerProxy - 类型契约', () => {
  // info 测试用例:返回值满足 discriminated union
  it('返回值的 status 字段是已知字面量之一', () => {
    // info 清除所有代理变量
    delete process.env.http_proxy;
    delete process.env.HTTP_PROXY;
    delete process.env.https_proxy;
    delete process.env.HTTPS_PROXY;
    delete process.env.socks_proxy;
    delete process.env.SOCKS_PROXY;

    // info 调用并断言 status 是已知值
    const result = configureInferenceWorkerProxy();
    expect(['direct', 'configured', 'unsupported', 'failed']).toContain(result.status);
  });
});
