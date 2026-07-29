// 模拟 Electron app，避免 ESM import.meta.url 解析错误
jest.mock('../utils/paths', () => ({
  appendNodeRequireToNodeOptions: jest.fn(
    (options: string, _preloadPath: string) => options,
  ),
}));

jest.mock('../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

import { buildGatewayRuntimeEnv } from './process-launcher';

describe('buildGatewayRuntimeEnv', () => {
  it('返回包含 OPENCLAW_DISABLE_BONJOUR 环境变量值为 1', () => {
    const env = buildGatewayRuntimeEnv();
    expect(env.OPENCLAW_DISABLE_BONJOUR).toBe('1');
  });

  it('返回包含 OPENCLAW_GATEWAY_STARTUP_TRACE 环境变量值为 1', () => {
    const env = buildGatewayRuntimeEnv();
    expect(env.OPENCLAW_GATEWAY_STARTUP_TRACE).toBe('1');
  });
});