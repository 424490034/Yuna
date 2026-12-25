/**
 * Writing 状态更新建议运行器测试：假本地模型客户端。
 * @jest-environment node
 */
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import type { WritingProjectState } from '../../../../shared/localLlm/writing';
import { runWritingStateUpdate } from '../writingStateUpdate';
import { getIdeCloudRuntime } from '../ideCloudRuntime';

jest.mock('../ideCloudRuntime', () => ({ getIdeCloudRuntime: jest.fn() }));

describe('runWritingStateUpdate', () => {
  it('发送带状态事实与场景正文的请求并解析 changes', async () => {
    const chatCompletions = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: JSON.stringify({
                changes: [
                  { op: 'add', entity: 'Wren', kind: 'location', value: 'Harbour', about: null },
                  { op: 'end', factId: 'f1', reason: 'left the lighthouse' },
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
      texts: { s1: 'Wren left the lighthouse and walked to the harbour.' },
      bible: [
        { id: 'wren', name: 'Wren', kind: 'character', aliases: [], triggers: [], priority: 50, always: false, body: '', problems: [] },
      ],
      state: [
        { id: 'f1', entity: 'wren', kind: 'location', value: 'Lighthouse', about: null, from: 's1', until: null },
      ],
      guided: {
        step: 'settings',
        settings: { genre: '', premise: '', tone: '', pov: '', style: '' },
        planningChapterId: null,
        writingSceneId: null,
        updatedAt: 0,
      },
      style: '',
    };
    const changes = await runWritingStateUpdate(service, () => undefined, state, 's1');
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ op: 'add', entity: 'Wren', kind: 'location' });
    const call = (chatCompletions.mock.calls[0] as unknown as [{ messages: { content: string }[]; response_format: { json_schema: { schema: { required: string[] } } } }])[0];
    expect(call.messages[1].content).toContain('[f1] Wren');
    expect(call.messages[1].content).toContain('Wren left the lighthouse');
    expect(call.response_format.json_schema.schema.required).toEqual(['changes']);
  });

  it('写作状态更新使用云端模型时走 IDE 运行时', async () => {
    const key = 'ide-cloud/prov-a/entry-b';
    const chat = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [
          {
            message: {
              role: 'assistant',
              content: JSON.stringify({ changes: [{ op: 'add', entity: 'Wren', kind: 'location', value: 'Harbour', about: null }] }),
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
      texts: { s1: 'Wren walked to the harbour.' },
      bible: [],
      state: [],
      guided: {
        step: 'settings', settings: { genre: '', premise: '', tone: '', pov: '', style: '' },
        planningChapterId: null, writingSceneId: null, updatedAt: 0,
      },
      style: '',
    } as unknown as WritingProjectState;
    const changes = await runWritingStateUpdate(
      { getSnapshot: () => ({ instances: [], models: [] }), refreshInstances: async () => undefined, loadInstance: async () => { throw new Error('cloud model must not load a local instance'); }, getSupervisor: () => ({ getHttpClient: () => null }) } as never,
      () => undefined,
      state,
      's1',
    );
    expect(changes).toHaveLength(1);
    expect(chat).toHaveBeenCalledWith(expect.objectContaining({ model: key }));
  });
});
