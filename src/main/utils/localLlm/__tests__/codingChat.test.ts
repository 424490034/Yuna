/**
 * Coding 模式对话测试：使用假本地模型客户端。
 * @jest-environment node
 */
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import { CODING_SYSTEM_PROMPT, runCodingChat, runModeChat } from '../codingChat';

describe('runCodingChat', () => {
  it('构造 system 提示与对话消息并返回模型文本', async () => {
    const chatCompletions = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'console.log(1)' },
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
    const result = await runCodingChat(service, () => undefined, {
      modelId: 'model-a',
      messages: [{ role: 'user', content: 'print 1' }],
    });
    expect(result.text).toBe('console.log(1)');
    const call = (chatCompletions.mock.calls[0] as unknown as [{ model: string; messages: { role: string; content: string }[]; max_tokens: number }])[0];
    expect(call.model).toBe('model-a');
    expect(call.messages[0].role).toBe('system');
    expect(call.messages[0].content).toContain('coding assistant');
    expect(call.messages[1]).toEqual({ role: 'user', content: 'print 1' });
    expect(call.max_tokens).toBe(1024);
    expect(CODING_SYSTEM_PROMPT).toContain('coding assistant');
  });

  it('云模型 id 走 OpenRouter 分支（缺少配置路径时报错）', async () => {
    const service = {
      getSnapshot: () => ({ instances: [], models: [] }) as unknown as LocalLlmSnapshot,
      refreshInstances: async () => undefined,
      loadInstance: async () => ({ fault: null }),
      getSupervisor: () => ({ getHttpClient: () => null }),
    };
    await expect(
      runModeChat(service, () => undefined, {
        mode: 'coding',
        systemPrompt: 'sys',
        modelId: 'openrouter/a/b',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toThrow('OpenRouter 服务不可用');
  });
});
