/**
 * @jest-environment node
 */
// info 模型目录处理器单测：无凭据仍出本地静态目录、网关 roster 缺失时按目录消费

import { getGatewayManager } from '../../instance';
import { getProviderService } from '../../../../../openclaw/services/providers/provider-service';
import { getProviderConfig } from '../../../../../openclaw/utils/provider-registry';
import catalogHandler from '../catalog';

jest.mock('../../instance', () => ({
  getGatewayManager: jest.fn(),
}));

jest.mock('../../../../../openclaw/services/providers/provider-service', () => ({
  getProviderService: jest.fn(),
}));

jest.mock('../../../../../openclaw/utils/provider-registry', () => ({
  getProviderConfig: jest.fn(),
}));

/* 网关管理器桩类型（仅使用目录处理所需字段） */
type ManagerStub = ReturnType<typeof getGatewayManager>;

/* 提供商服务桩类型 */
type ProviderServiceStub = ReturnType<typeof getProviderService>;

/* 目录处理入参类型 */
type CatalogHandlerProps = Parameters<typeof catalogHandler>[0];

/* 构造目录处理入参 */
function buildProps(): CatalogHandlerProps {
  return { requestBody: { body: {} } } as unknown as CatalogHandlerProps;
}

describe('模型目录处理器', () => {
  const getGatewayManagerMock = jest.mocked(getGatewayManager);
  const getProviderServiceMock = jest.mocked(getProviderService);
  const getProviderConfigMock = jest.mocked(getProviderConfig);

  beforeEach(() => {
    getGatewayManagerMock.mockReset();
    getProviderServiceMock.mockReset();
    getProviderConfigMock.mockReset();
    getProviderConfigMock.mockReturnValue({
      baseUrl: 'https://api.example.com/v1',
      api: 'openai-completions',
      apiKeyEnv: 'EXAMPLE_API_KEY',
      models: [
        {
          id: 'glm-5.4',
          name: 'GLM-5.4',
          reasoning: true,
          input: ['text', 'image'],
          contextWindow: 1000000,
        },
      ],
    } as unknown as ReturnType<typeof getProviderConfig>);
  });

  it('账户未配置凭据时仍返回静态模型目录，roster 缺失不影响结果', async () => {
    const rpc = jest.fn<Promise<unknown>, [string, unknown?, number?]>(
      async () => ({
        models: [{ id: 'acct-1/gateway-only', provider: 'acct-1', name: '仅网关' }],
      }),
    );
    getGatewayManagerMock.mockReturnValue({
      isConnected: () => true,
      rpc,
    } as unknown as ManagerStub);
    getProviderServiceMock.mockReturnValue({
      listAccounts: async () => [
        {
          id: 'acct-1',
          vendorId: 'zai',
          model: 'glm-5.4',
          metadata: { customModels: [] },
        },
      ],
    } as unknown as ProviderServiceStub);

    const response = await catalogHandler(buildProps());

    expect(response.result?.map((item) => item.id)).toEqual([
      'acct-1/glm-5.4',
      'acct-1/gateway-only',
    ]);
    // info 网关未提供 roster 时只消费 models.catalog，不额外请求 /v1/pi/models
    expect(rpc.mock.calls.map(([method]) => method)).toEqual(['models.catalog']);
    expect(response.result?.[0]).not.toHaveProperty('apiKey');
  });

  it('网关未连接时直接返回本地静态目录', async () => {
    getGatewayManagerMock.mockReturnValue({
      isConnected: () => false,
      rpc: jest.fn(),
    } as unknown as ManagerStub);
    getProviderServiceMock.mockReturnValue({
      listAccounts: async () => [
        { id: 'acct-2', vendorId: 'zhipu', model: 'glm-5.4', metadata: {} },
      ],
    } as unknown as ProviderServiceStub);

    const response = await catalogHandler(buildProps());

    expect(response.result?.map((item) => item.id)).toEqual(['acct-2/glm-5.4']);
  });
});
