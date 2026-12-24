/**
 * vast.ai 面板服务测试：假 fetch + 假 safeStorage 下的密钥 / 余额 / 实例 / 标记。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VastService } from '../vastService';

describe('VastService', () => {
  it('保存密钥后可查余额、实例与标记机器', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vast-service-'));
    const machinesFile = path.join(root, 'vast-machines.json');
    const prevEnv = process.env.LOCAL_LLM_VAST_MACHINES_FILE;
    process.env.LOCAL_LLM_VAST_MACHINES_FILE = machinesFile;
    try {
      const fetchImpl = jest.fn(async (url: string, init?: { method?: string }) => {
        if (url.includes('/users/current/')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ credit: 8.5 }) } as never;
        }
        if (url.includes('/instances/')) {
          if (init?.method === 'PUT') return { ok: true, status: 200, text: async () => '{"success":true}' } as never;
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({ instances: [{ id: 9, actual_status: 'running', num_gpus: 1 }], next_token: '' }),
          } as never;
        }
        if (url.includes('/bundles/')) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                offers: [{ id: 3, dph_total: 0.2, num_gpus: 1, gpu_ram: 24564, machine_id: 77 }],
              }),
          } as never;
        }
        // 租用请求：返回新合约号
        if (url.includes('/asks/') && init?.method === 'PUT') {
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({ success: true, new_contract: 99 }),
          } as never;
        }
        return { ok: true, status: 200, text: async () => '{}' } as never;
      }) as unknown as typeof fetch;
      const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: (text: string) => Buffer.from(`enc:${text}`),
        decryptString: (data: Buffer) => data.toString().replace(/^enc:/, ''),
      };
      const service = new VastService({ dir: root, fetchImpl, safeStorage });
      expect((await service.status()).keySaved).toBe(false);
      await service.setKey('vast-key-123');
      const status = await service.status();
      expect(status.keySaved).toBe(true);
      expect(status.credit).toBe(8.5);
      const instances = await service.instances();
      expect(instances[0].id).toBe(9);
      await service.instanceAction(9, 'stop');
      const search = await service.searchOffers({ minVramGb: 24, gpuName: '', maxGpus: 1, maxDollarsPerHour: 1, diskGb: 60, minReliability: 0.9, minInetDownMbps: 100, sort: 'price' });
      expect(search.offers).toHaveLength(1);
      const marked = await service.markMachine('favorite', { machineId: 77, note: 'good', gpu: 'RTX', hostId: null, dph: 0.2 });
      expect(marked.favorites).toHaveLength(1);
      const cleared = await service.unmarkMachine('favorite', 77);
      expect(cleared.favorites).toHaveLength(0);
      expect((await service.machines()).ignored).toEqual([]);
      // 租用与附着名单
      const rented = await service.rent(11, { diskGb: 40, label: 'yuna-test' });
      expect(rented.contractId).toBe(99);
      expect((await service.rentals()).app).toContain(99);
      const attached = await service.attach(5);
      expect(attached.attached).toContain(5);
      const detached = await service.detach(5);
      expect(detached.attached).not.toContain(5);
    } finally {
      if (prevEnv === undefined) delete process.env.LOCAL_LLM_VAST_MACHINES_FILE;
      else process.env.LOCAL_LLM_VAST_MACHINES_FILE = prevEnv;
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
