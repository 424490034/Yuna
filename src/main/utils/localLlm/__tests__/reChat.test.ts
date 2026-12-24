/**
 * Reverse engineering 模式对话测试。
 * @jest-environment node
 */
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import { RE_SYSTEM_PROMPT, runReChat } from '../reChat';

describe('runReChat', () => {
  it('使用 re 模式系统提示并返回模型文本', async () => {
    const chatCompletions = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'ANSWER: 0x1234' },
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
    const result = await runReChat(service, () => undefined, {
      modelId: 'model-a',
      messages: [{ role: 'user', content: 'Analyse this: ...' }],
    });
    expect(result.text).toBe('ANSWER: 0x1234');
    const call = (chatCompletions.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }])[0];
    expect(call.messages[0].content).toContain('reverse engineer');
    expect(RE_SYSTEM_PROMPT).toContain('no tools');
    expect(call.messages[1]).toEqual({ role: 'user', content: 'Analyse this: ...' });
  });
});
