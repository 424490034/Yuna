/**
 * 本地模型网关保留 providerId 测试。
 */

import { LOCAL_LLM_PROVIDER_ID } from '../../localLlm/contracts';
import {
  normalizeLocalModelGatewayProviders,
  parseLocalGatewayModelAddress,
  resolveLocalGatewayProviderBinding,
} from '../localModelGateway';

describe('local-llm 保留 providerId', () => {
  it('归一化供应商绑定会过滤 local-llm，普通供应商不受影响', () => {
    const providers = normalizeLocalModelGatewayProviders([
      {
        providerId: LOCAL_LLM_PROVIDER_ID,
        providerLabel: '伪装供应商',
        priority: 1,
        models: [{ modelId: 'model-a', modelLabel: 'A' }],
      },
      {
        providerId: 'cloud-provider',
        providerLabel: 'Cloud',
        priority: 2,
        models: [{ modelId: 'cloud-model', modelLabel: 'Cloud Model' }],
      },
    ]);
    expect(providers.map((provider) => provider.providerId)).toEqual(['cloud-provider']);
  });

  it('local-llm 地址仍按显式前缀解析且不会被普通绑定命中', () => {
    const address = parseLocalGatewayModelAddress('local-llm:model-a');
    expect(address).toEqual({ providerId: 'local-llm', modelId: 'model-a' });
    const providers = normalizeLocalModelGatewayProviders([
      {
        providerId: 'cloud-provider',
        providerLabel: 'Cloud',
        priority: 1,
        models: [{ modelId: 'model-a', modelLabel: 'A' }],
      },
    ]);
    expect(
      resolveLocalGatewayProviderBinding(providers, 'model-a', LOCAL_LLM_PROVIDER_ID),
    ).toBeNull();
  });
});
