/**
 * 评审服务测试：假模型客户端下的单次与正反两次裁决。
 * @jest-environment node
 */
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import type { JudgeJob } from '../../../../shared/localLlm/judge';
import { JudgeService } from '../judgeService';
import { getIdeCloudRuntime } from '../ideCloudRuntime';

jest.mock('../ideCloudRuntime', () => ({ getIdeCloudRuntime: jest.fn() }));

// 等待任务结束
async function waitDone(service: JudgeService, jobId: string): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    const job = service.active().find((item) => item.jobId === jobId);
    if (!job) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('timeout');
}

// 构造评审服务
function makeService(chatCompletions: jest.Mock): JudgeService {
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
  return new JudgeService({ service: service as never });
}

// 测试任务
function makeJob(bothOrders: boolean): JudgeJob {
  return {
    source: 'wbench',
    sourceId: 'run1',
    modelId: 'm1',
    criteria: '',
    bothOrders,
    items: [{ key: 'k1', task: 't', a: 'first', b: 'second' }],
  };
}

describe('JudgeService', () => {
  it('单次评审给出候选 a 胜', async () => {
    const chatCompletions = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: '{"winner":"1","reason":"better"}' },
            finish_reason: 'stop',
          },
        ],
      },
    }));
    const service = makeService(chatCompletions);
    const jobId = service.start(makeJob(false));
    await waitDone(service, jobId);
    const verdicts = service.getVerdicts(jobId);
    expect(verdicts).toHaveLength(1);
    expect(verdicts[0].verdict).toMatchObject({ winner: 'a', reason: 'better' });
    expect(chatCompletions).toHaveBeenCalledTimes(1);
  });

  it('正反两次不一致时按平局处理', async () => {
    const chatCompletions = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: '{"winner":"1","reason":"better"}' },
            finish_reason: 'stop',
          },
        ],
      },
    }));
    const service = makeService(chatCompletions);
    const jobId = service.start(makeJob(true));
    await waitDone(service, jobId);
    const verdicts = service.getVerdicts(jobId);
    expect(verdicts[0].verdict).toMatchObject({ winner: 'tie', consistent: false });
    expect(chatCompletions).toHaveBeenCalledTimes(2);
  });

  it('云端评审模型走 IDE 运行时', async () => {
    const key = 'ide-cloud/prov-a/entry-b';
    const chat = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [
          { message: { role: 'assistant', content: '{"winner":"1","reason":"better"}' }, finish_reason: 'stop' },
        ],
      },
    }));
    (getIdeCloudRuntime as jest.Mock).mockReturnValue({ chat });
    const service = new JudgeService({ service: { getSnapshot: () => ({ instances: [], models: [] }) } as never });
    const job = { ...makeJob(false), modelId: key };
    const jobId = service.start(job);
    await waitDone(service, jobId);
    expect(service.getVerdicts(jobId)[0].verdict).toMatchObject({ winner: 'a' });
    expect(chat).toHaveBeenCalledWith(expect.objectContaining({ model: key }));
  });
});
