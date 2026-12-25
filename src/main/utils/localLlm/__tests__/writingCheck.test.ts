/**
 * Writing 检查运行器测试：假本地模型客户端。
 * @jest-environment node
 */
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import type { WritingProjectState } from '../../../../shared/localLlm/writing';
import { runWritingCheck } from '../writingCheck';
import { getIdeCloudRuntime } from '../ideCloudRuntime';

jest.mock('../ideCloudRuntime', () => ({ getIdeCloudRuntime: jest.fn() }));

describe('runWritingCheck', () => {
  it('发送场景检查请求并解析 findings', async () => {
    const chatCompletions = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: JSON.stringify({
                findings: [
                  {
                    type: 'continuity',
                    quote: 'the blue key',
                    problem: 'She lost the key.',
                    conflictsWith: 'state before',
                    suggestion: 'Remove it.',
                  },
                ],
              }),
            },
            finish_reason: 'stop',
          },
        ],
      },
    }));
    const snapshot = {
      instances: [{ id: 'inst-1', modelId: 'model-a', state: 'ready' }],
      models: [{ id: 'model-a', contextLength: 8192 }],
    } as unknown as LocalLlmSnapshot;
    const service = {
      getSnapshot: () => snapshot,
      refreshInstances: async () => undefined,
      loadInstance: async () => ({ fault: null }),
      getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions }) as never }),
    };
    const state: WritingProjectState = {
      project: { format: 1, id: 'p1', title: '灯塔', createdAt: 1, updatedAt: 1, modelId: 'model-a' },
      outline: {
        format: 1,
        chapters: [
          {
            id: 'c1',
            title: '第一章',
            act: '',
            summary: '',
            scenes: [
              { id: 's1', title: '场景 1', beats: '', summary: '', status: 'draft', targetWords: null },
            ],
          },
        ],
      },
      texts: { s1: 'She holds the blue key.' },
      bible: [],
      state: [],
      guided: {
        step: 'settings',
        settings: { genre: '', premise: '', tone: '', pov: '', style: '' },
        planningChapterId: null,
        writingSceneId: null,
        updatedAt: 0,
      },
      style: '',
    };
    const findings = await runWritingCheck(service, () => undefined, state, 's1');
    expect(findings).toHaveLength(1);
    expect(findings[0].quote).toBe('the blue key');
    const call = (chatCompletions.mock.calls[0] as unknown as [{ messages: { content: string }[]; response_format: { json_schema: { schema: { required: string[] } } } }])[0];
    expect(call.messages[1].content).toContain('She holds the blue key.');
    expect(call.response_format.json_schema.schema.required).toEqual(['findings']);
  });

  it('写作检查使用云端模型时走 IDE 运行时', async () => {
    const key = 'ide-cloud/prov-a/entry-b';
    const chat = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [
          {
            message: {
              role: 'assistant',
              content: JSON.stringify({ findings: [{ type: 'continuity', quote: 'blue key', problem: 'lost' }] }),
            },
            finish_reason: 'stop',
          },
        ],
      },
    }));
    (getIdeCloudRuntime as jest.Mock).mockReturnValue({ chat });
    const state = {
      project: { format: 1, id: 'p1', title: '灯塔', createdAt: 1, updatedAt: 1, modelId: key },
      outline: {
        format: 1,
        chapters: [
          {
            id: 'c1', title: '第一章', act: '', summary: '',
            scenes: [{ id: 's1', title: '场景 1', beats: '', summary: '', status: 'draft', targetWords: null }],
          },
        ],
      },
      texts: { s1: 'She holds the blue key.' },
      bible: [],
      state: [],
      guided: {
        step: 'settings', settings: { genre: '', premise: '', tone: '', pov: '', style: '' },
        planningChapterId: null, writingSceneId: null, updatedAt: 0,
      },
      style: '',
    } as unknown as WritingProjectState;
    const findings = await runWritingCheck(
      { getSnapshot: () => ({ instances: [], models: [] }), refreshInstances: async () => undefined, loadInstance: async () => { throw new Error('cloud model must not load a local instance'); }, getSupervisor: () => ({ getHttpClient: () => null }) } as never,
      () => undefined,
      state,
      's1',
    );
    expect(findings).toHaveLength(1);
    expect(chat).toHaveBeenCalledWith(expect.objectContaining({ model: key }));
  });
});
