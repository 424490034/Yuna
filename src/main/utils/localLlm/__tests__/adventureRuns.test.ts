/**
 * Adventure 生成任务测试：真实 AdventureStore + 假的本地模型客户端。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AdventureJob } from '../../../../shared/localLlm/adventure';
import { AdventureRuns } from '../adventureRuns';
import { AdventureStore } from '../adventureStore';
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';

// 等待任务进入终态
async function waitFinished(runs: AdventureRuns, jobId: string): Promise<AdventureJob> {
  for (let i = 0; i < 300; i += 1) {
    const job = runs.list('adv-test-0001').find((item) => item.id === jobId);
    if (job && (job.status === 'done' || job.status === 'error' || job.status === 'stopped')) {
      return job;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timeout');
}

describe('AdventureRuns', () => {
  it('开篇请求生成段落与选项并保存到存档', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'adv-runs-'));
    try {
      const store = new AdventureStore({ dir: path.join(root, 'adventures') });
      const adv = await store.create(
        { title: '测试冒险', genre: 'Fantasy', premise: 'A test.', character: '', tone: '', length: 'short', choiceCount: 3, modelId: 'model-a', temperature: null },
        undefined,
        'adv-test-0001',
      );
      const chatCompletions = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          value: {
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: 'You stand at a fork in the road.' },
                finish_reason: 'stop',
              },
            ],
          },
        })
        .mockResolvedValueOnce({
          ok: true,
          value: {
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: JSON.stringify({
                    choices: ['Go left', 'Go right', 'Wait'],
                    ended: false,
                    changes: { addItems: ['rope'], removeItems: [], setStats: [{ name: 'Health', value: 10 }], removeStats: [], addFlags: [], removeFlags: [] },
                  }),
                },
                finish_reason: 'stop',
              },
            ],
          },
        });
      const snapshot = {
        instances: [{ id: 'inst-1', modelId: 'model-a', state: 'ready' }],
        models: [{ id: 'model-a', contextLength: 8192 }],
      } as unknown as LocalLlmSnapshot;
      const jobs: AdventureJob[] = [];
      const runs = new AdventureRuns({
        store,
        service: {
          getSnapshot: () => snapshot,
          refreshInstances: async () => undefined,
          loadInstance: async () => ({ fault: null }),
          getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions }) as never }),
        },
        emit: (job) => jobs.push(job),
      });
      const job = await runs.play({
        adventureId: adv.id,
        parentId: null,
        input: { kind: 'start' },
      });
      const finished = await waitFinished(runs, job.id);
      expect(finished.status).toBe('done');
      expect(chatCompletions).toHaveBeenCalledTimes(2);
      const saved = await store.get(adv.id);
      expect(saved.rootId).not.toBeNull();
      const rootNode = saved.nodes[saved.rootId as string];
      expect(rootNode.text).toBe('You stand at a fork in the road.');
      expect(rootNode.choices.map((choice) => choice.text)).toEqual(['Go left', 'Go right', 'Wait']);
      expect(rootNode.state.inventory).toEqual(['rope']);
      expect(rootNode.state.stats.Health).toBe(10);
      expect(jobs.some((item) => item.status === 'choosing')).toBe(true);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
