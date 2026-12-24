/**
 * vast.ai 客户端测试：筛选规范化、响应解析与带假 fetch 的客户端方法。
 * @jest-environment node
 */
import { cleanOfferFilter, offerSearchBody, parseInstance, parseOffer, VastApi, type FetchResponse } from '../vastApi';

// 构造假响应
function jsonResponse(body: unknown, status = 200): FetchResponse {
  return { status, text: async () => JSON.stringify(body) };
}

describe('vastApi', () => {
  it('规范化筛选并构造搜索体', () => {
    const filter = cleanOfferFilter({ minVramGb: 10000, maxGpus: 0, sort: 'nope', gpuName: 'RTX 4090' });
    expect(filter.minVramGb).toBe(2000);
    expect(filter.maxGpus).toBe(1);
    expect(filter.sort).toBe('price');
    const body = offerSearchBody(filter);
    expect(body.type).toBe('ondemand');
    expect(body.limit).toBe(64);
    expect(body.gpu_name).toEqual({ eq: 'RTX 4090' });
  });

  it('解析优惠与实例', () => {
    const offer = parseOffer({ id: 1, dph_total: 0.5, num_gpus: 1, gpu_ram: 24564, machine_id: 7, reliability2: 0.99 });
    expect(offer).toMatchObject({ id: 1, machineId: 7, dollarsPerHour: 0.5, reliability: 0.99 });
    expect(parseOffer({ id: 'x' })).toBeNull();
    const instance = parseInstance({ id: 5, actual_status: 'RUNNING', num_gpus: 1, disk_space: 50, storage_cost: 0.2 });
    expect(instance).toMatchObject({ id: 5, status: 'running', diskGb: 50 });
    expect(instance?.storageDollarsPerHour).toBeCloseTo(0.0137, 3);
  });

  it('客户端：搜索优惠、租用、余额、SSH key 与实例列表', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.endsWith('/bundles/')) {
        return jsonResponse({
          offers: [{ id: 11, dph_total: 0.4, num_gpus: 1, gpu_ram: 24564, machine_id: 3 }],
        });
      }
      if (url.includes('/users/current/')) return jsonResponse({ credit: 12.5 });
      if (url.endsWith('/ssh/')) return jsonResponse({ keys: [{ public_key: 'ssh-rsa AAA' }] });
      if (url.endsWith('/asks/11/')) return jsonResponse({ success: true, new_contract: 99 });
      if (url.includes('/instances/')) {
        return jsonResponse({ instances: [{ id: 5, actual_status: 'running', num_gpus: 1 }], next_token: '' });
      }
      return jsonResponse({}, 404);
    });
    const api = new VastApi({ key: async () => 'k', fetch: fetchImpl as never, sleep: async () => undefined });
    const search = await api.searchOffers(cleanOfferFilter({}));
    expect(search.offers).toHaveLength(1);
    expect(search.hidden).toHaveLength(0);
    expect(await api.rent({ offerId: 11, image: 'img', diskGb: 50, label: 'l', onstart: '' })).toEqual({ contractId: 99 });
    expect(await api.currentUser()).toEqual({ credit: 12.5 });
    expect(await api.sshKeys()).toEqual(['ssh-rsa AAA']);
    expect((await api.listInstances())[0].id).toBe(5);
    const noKey = new VastApi({ key: async () => null });
    await expect(noKey.currentUser()).rejects.toMatchObject({ kind: 'no-key', definite: true });
  });
});
