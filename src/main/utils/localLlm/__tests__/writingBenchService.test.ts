/**
 * 写作基准服务测试：保存、生成输出、配对与删除。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import { newRun } from '../../../../shared/localLlm/writingBench';
import { WritingBenchService } from '../writingBenchService';
import { getIdeCloudRuntime } from '../ideCloudRuntime';

jest.mock('../ideCloudRuntime', () => ({ getIdeCloudRuntime: jest.fn() }));

describe('WritingBenchService', () => {
  it('保存运行、生成输出并自动配对', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wbench-'));
    try {
      const chatCompletions = jest.fn(async () => ({
        ok: true as const,
        value: {
          choices: [
            { index: 0, message: { role: 'assistant', content: 'prose text' }, finish_reason: 'stop' },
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
      const bench = new WritingBenchService({ dir: root, service: service as never });
      const run = newRun(
        {
          label: 'run',
          prompts: [{ id: 'p1', title: 'P', text: 'write', builtin: true }],
          candidates: [
            { id: 'c1', label: 'A', modelId: 'm1', modelName: 'M1', sampling: { temperature: 0.8 }, load: null },
            { id: 'c2', label: 'B', modelId: 'm1', modelName: 'M1', sampling: { temperature: 0.8 }, load: null },
          ],
          seeds: [1],
          maxTokens: 100,
        },
        't',
        'r1',
      );
      await bench.save(run);
      await bench.start('r1');
      for (let i = 0; i < 200; i += 1) {
        const current = await bench.get('r1');
        if (current.status === 'done') break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const finished = await bench.get('r1');
      expect(finished.status).toBe('done');
      expect(finished.outputs.every((o) => o.status === 'done' && o.text === 'prose text')).toBe(true);
      expect(finished.pairs).toHaveLength(1);
      expect(await bench.list()).toHaveLength(1);
      await bench.remove('r1');
      expect(await bench.list()).toEqual([]);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('云端候选走 IDE 运行时，不加载本地实例', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wbench-cloud-'));
    try {
      const key = 'ide-cloud/prov-a/entry-b';
      const chat = jest.fn(async () => ({
        ok: true as const,
        value: { choices: [{ message: { role: 'assistant', content: 'cloud prose' }, finish_reason: 'stop' }] },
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
      const bench = new WritingBenchService({ dir: root, service: service as never });
      const run = newRun(
        {
          label: 'cloud run',
          prompts: [{ id: 'p1', title: 'P', text: 'write', builtin: true }],
          candidates: [
            { id: 'c1', label: 'A', modelId: key, modelName: 'Cloud', sampling: { temperature: 0.8 }, load: null },
            { id: 'c2', label: 'B', modelId: key, modelName: 'Cloud', sampling: { temperature: 0.8 }, load: null },
          ],
          seeds: [1],
          maxTokens: 100,
        },
        't',
        'r-cloud',
      );
      await bench.save(run);
      await bench.start('r-cloud');
      for (let i = 0; i < 100; i += 1) {
        if ((await bench.get('r-cloud')).status === 'done') break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const finished = await bench.get('r-cloud');
      expect(finished.status).toBe('done');
      expect(finished.outputs.every((item) => item.status === 'done' && item.text === 'cloud prose')).toBe(true);
      expect(loadInstance).not.toHaveBeenCalled();
      expect(chat).toHaveBeenCalledWith(expect.objectContaining({ model: key }));
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
