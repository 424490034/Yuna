/**
 * OpenRouter 服务测试：假 fetch + 假 safeStorage 下的密钥、目录、模型与选项。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OpenRouterService, parseCloudModel } from '../openRouterService';

describe('OpenRouterService', () => {
  it('解析模型、保存密钥、读取目录并管理模型与选项', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'openrouter-'));
    try {
      const fetchImpl = jest.fn(async (url: string) => {
        if (url.endsWith('/key')) {
          return { ok: true, json: async () => ({ data: { label: 'k', limit_remaining: 5 } }) };
        }
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                id: 'a/b',
                name: 'AB',
                context_length: 100000,
                pricing: { prompt: '0.000001', completion: '0.000002' },
                supported_parameters: ['temperature'],
              },
            ],
          }),
        };
      }) as unknown as typeof fetch;
      const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: (text: string) => Buffer.from(`enc:${text}`),
        decryptString: (data: Buffer) => data.toString().replace(/^enc:/, ''),
      };
      const service = new OpenRouterService({ dir: root, fetchImpl, safeStorage });
      expect((await service.getState()).models).toEqual([]);
      const keyed = await service.setKey('sk-test');
      expect(keyed.keySaved).toBe(true);
      expect(keyed.key).toMatchObject({ label: 'k', limitRemaining: 5 });
      const catalog = await service.catalog(false);
      expect(catalog.models).toHaveLength(1);
      expect(catalog.models[0].prices.prompt).toBe(1);
      const added = await service.addModel('a/b');
      expect(added.models).toHaveLength(1);
      expect(added.models[0].contextLimit).toBe(32768);
      const updated = await service.updateModel('a/b', { contextLimit: 10 });
      expect(updated.models[0].contextLimit).toBe(2048);
      expect((await service.setOptions({ dailyLimitUsd: 2 })).options.dailyLimitUsd).toBe(2);
      expect((await service.removeModel('a/b')).models).toEqual([]);
      expect(parseCloudModel({ id: 'x' })).toMatchObject({ slug: 'x', free: true });
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
