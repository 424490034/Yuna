/**
 * subagentWorkerStreamAdapter 工具失败单测：失败 tool-end 必须携带错误文本。
 */

import {
  createWorkerSubagentStream,
  type WorkerSubagentStreamPart,
} from './subagentWorkerStreamAdapter';
import type { WorkerTurnEvent, WorkerTurnOutcome } from './subagentWorkerTurnCore';

/** 测试模型配置（不发起真实网络请求） */
const MODEL_CONFIG = {
  runtimeConfig: {
    providerKey: 'test',
    accountId: 'test-account',
    modelId: 'test-model',
    modelRef: 'test/test-model',
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'sk-test-placeholder',
    apiProtocol: 'openai-completions' as const,
    vendorId: 'test',
  },
  systemPrompt: '测试',
  toolDefinitions: [],
};

describe('createWorkerSubagentStream 工具失败', () => {
  it('失败 tool-end 映射 error 文本且保留 output', async () => {
    const errorText = '写入失败：权限不足';
    const events: WorkerTurnEvent[] = [
      { type: 'tool-start', step: 0, toolCallId: 'c1', toolName: 'write', args: {} },
      {
        type: 'tool-end',
        step: 0,
        toolCallId: 'c1',
        toolName: 'write',
        isError: true,
        output: errorText,
      },
    ];
    const stream = createWorkerSubagentStream({
      turnId: 'task-1-r1',
      taskId: 'task-1',
      threadId: 'thread-1',
      model: MODEL_CONFIG,
      messages: [{ role: 'user' as const, content: '写入文件' }],
      maxSteps: 1,
      toolNames: ['write'],
      tools: {},
      runTurn: async ({ emit }) => {
        for (const event of events) {
          emit(event);
        }
        const outcome: WorkerTurnOutcome = { status: 'done', steps: 1, text: '' };
        return outcome;
      },
    });

    const parts: WorkerSubagentStreamPart[] = [];
    for await (const part of stream.fullStream) {
      parts.push(part);
    }

    const failed = parts.find((part) => part.type === 'tool-error');
    expect(failed?.output).toBe(errorText);
    expect(failed?.isError).toBe(true);
    expect(failed?.error).toBeInstanceOf(Error);
    expect(failed?.error?.message).toBe(errorText);
  });
});
