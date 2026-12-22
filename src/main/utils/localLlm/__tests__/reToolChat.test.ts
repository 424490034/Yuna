/**
 * RE 工具循环测试：假模型客户端 + 假 REA 工具。
 * @jest-environment node
 */
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import type { ReSession, ReToolInfo } from '../../../../shared/localLlm/re';
import { runReChatTurn } from '../reToolChat';

describe('runReChatTurn', () => {
  it('模型调用 REA 工具后回填结果并继续到最终回答', async () => {
    const chatCompletions = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true as const,
        value: {
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'call-1',
                    type: 'function',
                    function: { name: 'rea__open_binary', arguments: '{"path":"x.exe"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        ok: true as const,
        value: {
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'It is a small program.' },
              finish_reason: 'stop',
            },
          ],
        },
      });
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
    const tools: ReToolInfo[] = [
      {
        serverId: 's1',
        serverName: 'REA',
        name: 'rea__open_binary',
        description: 'Open a binary',
        inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
      },
    ];
    const callTool = jest.fn(async () => ({ text: 'opened ok', isError: false }));
    const session: ReSession = {
      id: 're-1',
      title: 'test',
      createdAt: 1,
      updatedAt: 1,
      modelId: 'model-a',
      messages: [],
      target: '',
      goal: '',
      outcome: 'unrated',
      notes: '',
    };
    const result = await runReChatTurn(
      {
        service,
        modeDefaults: () => undefined,
        listTools: async () => tools,
        callTool,
        systemPromptExtra: 'SKILLS SECTION HERE',
      },
      session,
      'Analyse x.exe',
    );
    expect(result.reply).toBe('It is a small program.');
    expect(result.toolsUsed).toEqual(['rea__open_binary']);
    expect(callTool).toHaveBeenCalledTimes(1);
    const toolMessage = result.session.messages.find((m) => m.role === 'tool');
    expect(toolMessage?.content).toBe('opened ok');
    const firstCall = (chatCompletions.mock.calls[0] as unknown as [{ tools: unknown[]; tool_choice: string }])[0];
    expect(firstCall.tools).toHaveLength(1);
    expect(firstCall.tool_choice).toBe('auto');
    const firstMessages = (
      chatCompletions.mock.calls[0] as unknown as [{ messages: { content: string }[] }]
    )[0].messages;
    expect(firstMessages[0].content).toContain('SKILLS SECTION HERE');
  });
});
