/**
 * 数据集服务测试：假模型客户端下的创建、生成、评审与导出。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import type { DatasetCreate } from '../../../../shared/localLlm/dataset';
import { DatasetService } from '../datasetService';
import { getIdeCloudRuntime } from '../ideCloudRuntime';

jest.mock('../ideCloudRuntime', () => ({ getIdeCloudRuntime: jest.fn() }));

describe('DatasetService', () => {
  it('创建运行、生成条目、评审并导出', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dataset-service-'));
    try {
      const chatCompletions = jest.fn(async () => ({
        ok: true as const,
        value: {
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'answer text' },
              finish_reason: 'stop',
            },
          ],
        },
      }));
      const snapshot = {
        instances: [{ id: 'inst-1', modelId: 'm1', state: 'ready' }],
        models: [{ id: 'm1', contextLength: 8192 }],
      } as unknown as LocalLlmSnapshot;
      const service = {
        getSnapshot: () => snapshot,
        refreshInstances: async () => undefined,
        loadInstance: async () => ({ fault: null }),
        getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions }) as never }),
      };
      const datasets = new DatasetService({
        dir: path.join(root, 'datasets'),
        service: service as never,
      });
      const req: DatasetCreate = {
        title: 'run',
        config: {
          template: 'Hi {{input}}',
          systemPrompt: '',
          models: [{ modelId: 'm1', temperature: 0.8, topP: null, maxTokens: 100 }],
          samples: 1,
          thinkingOff: true,
        },
        inputs: [{ input: 'a' }],
      };
      const created = await datasets.create(req);
      expect(created.items).toHaveLength(1);
      await datasets.start(created.id);
      for (let i = 0; i < 100; i += 1) {
        const current = await datasets.get(created.id);
        if (current.status === 'done') break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const finished = await datasets.get(created.id);
      expect(finished.status).toBe('done');
      expect(finished.items[0].output).toBe('answer text');
      await datasets.mark(created.id, finished.items[0].id, { verdict: 'keep' });
      const exported = await datasets.exportRun(created.id, { undecided: false });
      expect(exported.train).toBe(1);
      const lines = (await fs.promises.readFile(path.join(exported.outDir, 'train.jsonl'), 'utf8')).trim().split('\n');
      expect(JSON.parse(lines[0]).messages[1].content).toBe('answer text');
      expect((await datasets.list()).map((s) => s.id)).toContain(created.id);
      await datasets.remove(created.id);
      expect(await datasets.list()).toEqual([]);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('云端模型走 IDE 运行时，不加载本地实例', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dataset-service-cloud-'));
    try {
      const key = 'ide-cloud/prov-a/entry-b';
      const chat = jest.fn(async () => ({
        ok: true as const,
        value: { choices: [{ message: { role: 'assistant', content: 'cloud answer' }, finish_reason: 'stop' }] },
      }));
      (getIdeCloudRuntime as jest.Mock).mockReturnValue({ chat });
      const loadInstance = jest.fn(async () => {
        throw new Error('cloud model must not load a local instance');
      });
      const service = {
        getSnapshot: () => ({ instances: [], models: [] }),
        refreshInstances: async () => undefined,
        loadInstance,
        getSupervisor: () => ({ getHttpClient: () => null }),
      };
      const datasets = new DatasetService({
        dir: path.join(root, 'datasets'),
        service: service as never,
      });
      const created = await datasets.create({
        title: 'cloud run',
        config: {
          template: 'Hi {{input}}',
          systemPrompt: '',
          models: [{ modelId: key, temperature: 0.8, topP: null, maxTokens: 100 }],
          samples: 1,
          thinkingOff: true,
        },
        inputs: [{ input: 'a' }],
      });
      await datasets.start(created.id);
      for (let i = 0; i < 100; i += 1) {
        if ((await datasets.get(created.id)).status === 'done') break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const finished = await datasets.get(created.id);
      expect(finished.status).toBe('done');
      expect(finished.items[0].output).toBe('cloud answer');
      expect(loadInstance).not.toHaveBeenCalled();
      expect(chat).toHaveBeenCalledWith(expect.objectContaining({ model: key }));
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
