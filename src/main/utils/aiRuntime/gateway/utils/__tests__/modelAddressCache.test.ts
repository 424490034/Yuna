// info 模型地址缓存单测：命中复用、TTL 过期重查
const mockResolveGatewayModelAddress = jest.fn();
jest.mock('../models', () => ({
  resolveGatewayModelAddress: mockResolveGatewayModelAddress,
}));

import {
  clearGatewayModelAddressCache,
  MODEL_ADDRESS_CACHE_TTL_MS,
  resolveGatewayModelAddressCached,
} from '../modelAddressCache';

// info 构造解析结果
function createResolved(modelId: string) {
  return {
    providerId: 'provider-a',
    apiModelId: modelId,
    uniqueModelId: `provider-a::${modelId}`,
    provider: { id: 'provider-a' },
  };
}

describe('resolveGatewayModelAddressCached', () => {
  beforeEach(() => {
    clearGatewayModelAddressCache();
    jest.restoreAllMocks();
    mockResolveGatewayModelAddress.mockReset();
  });

  // info 首次解析后写入缓存，第二次不再调用底层解析
  it('缓存命中时复用解析结果', async () => {
    mockResolveGatewayModelAddress.mockResolvedValue(createResolved('m1'));

    const first = await resolveGatewayModelAddressCached('provider-a:m1');
    const second = await resolveGatewayModelAddressCached('provider-a:m1');

    expect(first).toEqual(createResolved('m1'));
    expect(second).toBe(first);
    expect(mockResolveGatewayModelAddress).toHaveBeenCalledTimes(1);
  });

  // info 超过 TTL 后重新解析
  it('TTL 到期后重新解析', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    mockResolveGatewayModelAddress.mockResolvedValue(createResolved('m1'));

    await resolveGatewayModelAddressCached('provider-a:m1');
    nowSpy.mockReturnValue(1_000 + MODEL_ADDRESS_CACHE_TTL_MS + 1);
    await resolveGatewayModelAddressCached('provider-a:m1');

    expect(mockResolveGatewayModelAddress).toHaveBeenCalledTimes(2);
  });
});
