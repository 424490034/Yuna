/**
 * @jest-environment node
 */
// info MCP 远程 fetch 配置单元测试
// info 覆盖凭据头丢弃告警与服务器 extraCa 装配

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { aiLogger } from '../../../logger';
import { __resetMcpExtraCaCache } from '../mcpExtraCaCore';
import { __resetMcpCaDispatcherCache } from '../mcpHttpFetchCore';
import { createConfiguredMcpFetch } from '../mcpRemoteFetchCore';
import type { McpServerConfig } from '../types';

// info 构造仅含请求头的最小配置
function makeConfig(over: Partial<McpServerConfig> = {}): McpServerConfig {
  return { headers: undefined, ...over } as McpServerConfig;
}

// info 每个用例清理 CA 缓存与环境变量
describe('createConfiguredMcpFetch', () => {
  let originalEnv: string | undefined;

  beforeEach(() => {
    originalEnv = process.env.NODE_EXTRA_CA_CERTS;
    delete process.env.NODE_EXTRA_CA_CERTS;
    __resetMcpExtraCaCache();
    __resetMcpCaDispatcherCache();
    (aiLogger.warn as jest.Mock).mockClear();
  });

  afterEach(() => {
    if (originalEnv === undefined) delete process.env.NODE_EXTRA_CA_CERTS;
    else process.env.NODE_EXTRA_CA_CERTS = originalEnv;
    __resetMcpExtraCaCache();
    __resetMcpCaDispatcherCache();
    jest.restoreAllMocks();
  });

  it('凭据头被丢弃时以 warn 上报头名且不含值', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
    const config = makeConfig({
      headers: { Authorization: 'Bearer super-secret', 'X-Api-Key': 'secret-key' },
    });
    const mcpFetch = createConfiguredMcpFetch(config);

    await mcpFetch('http://localhost/mcp', { method: 'POST' });

    const warnMock = aiLogger.warn as jest.Mock;
    expect(warnMock).toHaveBeenCalledTimes(1);
    const payload = warnMock.mock.calls[0][1] as { headerNames: string[] };
    expect(payload.headerNames).toEqual(['X-Api-Key']);
    expect(JSON.stringify(payload)).not.toContain('super-secret');
    expect(JSON.stringify(payload)).not.toContain('secret-key');
  });

  it('代理凭据与目标域凭据并存时不告警', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
    const config = makeConfig({
      headers: { Authorization: 'Bearer auth', 'Proxy-Authorization': 'Basic proxy' },
    });
    const mcpFetch = createConfiguredMcpFetch(config);

    await mcpFetch('http://localhost/mcp', { method: 'POST' });

    expect(aiLogger.warn).not.toHaveBeenCalled();
  });

  it('服务器 extraCa 内联 PEM 非法时抛可读错误', () => {
    const config = makeConfig({
      extraCa: '-----BEGIN CERTIFICATE-----\nnot-a-real-cert\n-----END CERTIFICATE-----',
    });
    expect(() => createConfiguredMcpFetch(config)).toThrow(/PEM/);
  });
});
