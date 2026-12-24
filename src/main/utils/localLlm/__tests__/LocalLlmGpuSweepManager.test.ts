/**
 * GPU 层数扫描管理器测试。
 * @jest-environment node
 */
import type { LocalLlmLoadRequest, LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import { LocalLlmGpuSweepManager } from '../LocalLlmGpuSweepManager';

// 等待任务结束
async function waitDone(
  manager: LocalLlmGpuSweepManager,
  taskId: string,
): Promise<ReturnType<LocalLlmGpuSweepManager['get']>> {
  for (let i = 0; i < 200; i += 1) {
    const status = manager.get(taskId);
    if (status && status.state !== 'running') {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timeout');
}

describe('LocalLlmGpuSweepManager', () => {
  it('依次加载每个候选层数、测速并卸载', async () => {
    let snapshot = {
      instances: [],
    } as unknown as LocalLlmSnapshot;
    const loadInstance = jest.fn(async (request: LocalLlmLoadRequest) => {
      snapshot = {
        ...snapshot,
        instances: [
          {
            id: `inst-${request.preset.gpuLayers}`,
            modelId: request.modelId,
            state: 'ready',
          },
        ],
      } as unknown as LocalLlmSnapshot;
      return { snapshot, fault: null };
    });
    const unloadInstance = jest.fn(async () => {
      snapshot = { ...snapshot, instances: [] } as unknown as LocalLlmSnapshot;
      return { snapshot, fault: null };
    });
    const client = {
      chatCompletions: jest.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return {
          ok: true as const,
          value: {
            choices: [{ message: { content: 'hello' } }],
            usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
          },
        };
      }),
    };
    let sample = 1000;
    const manager = new LocalLlmGpuSweepManager(
      {
        getSnapshot: () => snapshot,
        refreshInstances: async () => ({ snapshot, fault: null }),
        loadInstance,
        unloadInstance,
        getSupervisor: () => ({ getHttpClient: () => client as never }),
      },
      async () => {
        sample += 512;
        return sample;
      },
    );
    const task = manager.start({
      modelId: 'model-a',
      preset: { backend: 'cuda' },
      candidates: [8, 16],
    });
    const done = await waitDone(manager, task.taskId);
    expect(done?.state).toBe('done');
    expect(done?.rows.map((row) => row.gpuLayers)).toEqual([8, 16]);
    expect(done?.rows.every((row) => row.state === 'done' && row.elapsedMs !== null)).toBe(true);
    expect(done?.rows.every((row) => row.measuredVramBytes === 512)).toBe(true);
    expect(loadInstance.mock.calls.map((call) => call[0].preset.gpuLayers)).toEqual([8, 16]);
    expect(unloadInstance).toHaveBeenCalledTimes(2);
    expect(client.chatCompletions).toHaveBeenCalledTimes(2);
  });
});
