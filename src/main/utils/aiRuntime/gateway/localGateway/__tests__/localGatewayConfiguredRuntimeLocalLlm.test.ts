import { resolveConfiguredGatewayRuntime } from '../localGatewayConfiguredRuntime';

jest.mock("../LocalModelGatewayRegistry", () => ({
  localModelGatewayRegistry: {
    list: () => ({
      gateways: [
        {
          id: 'gw1',
          name: '测试网关',
          port: 23456,
          apiKey: 'k-test',
          protocol: 'openai',
          status: { running: true },
          providers: [],
        },
      ],
    }),
  },
}));

describe('resolveConfiguredGatewayRuntime 本地模型放行', () => {
  it('lockedProviderId 为 local-llm 时返回网关地址与 local-llm: 前缀模型名', () => {
    const r = resolveConfiguredGatewayRuntime('gw1', 'qwen-local', { lockedProviderId: 'local-llm' });
    expect(r).not.toBeNull();
    expect(r?.providerId).toBe('local-llm');
    expect(r?.modelId).toBe('local-llm:qwen-local');
    expect(r?.baseUrl).toContain('23456');
  });

  it('模型地址自带 local-llm: 前缀时同样解析到本地模型', () => {
    const r = resolveConfiguredGatewayRuntime('gw1', 'local-llm:vision-1', {});
    expect(r?.modelId).toBe('local-llm:vision-1');
  });

  it('普通云端模型仍按原逻辑无绑定返回 null（不影响云端逻辑）', () => {
    expect(resolveConfiguredGatewayRuntime('gw1', 'gpt-test', {})).toBeNull();
  });
});
