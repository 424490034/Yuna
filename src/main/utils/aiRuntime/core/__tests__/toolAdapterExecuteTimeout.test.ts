/** @jest-environment node */
// info 工具适配器执行超时接线单测：自定义 timeout 熔断、外部取消、正常完成
import { describe, expect, it } from '@jest/globals';

import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { createToolAdapter } from '../toolAdapter';

/** 适配器产物中可执行工具的最小形状 */
interface ExecutableTool {
  execute: (input: unknown, options?: unknown) => Promise<unknown>;
}

/** 取出适配器生成的可执行工具 */
function getExecutable(tool: AnyAgentTool): ExecutableTool {
  const set = createToolAdapter([tool]);
  return set[tool.name] as unknown as ExecutableTool;
}

describe('createToolAdapter 执行超时接线', () => {
  it('超过工具自定义 timeout → 抛超时并向工具下发 abort', async () => {
    let toolSignal: AbortSignal | undefined;
    const tool: AnyAgentTool = {
      name: 'hang_tool',
      description: 'hang',
      parameters: {},
      timeout: 5,
      execute: async () => 'unused',
      executeWithContext: async (_input, context) => {
        toolSignal = context.signal;
        return new Promise<string>((resolve) => {
          context.signal?.addEventListener('abort', () => resolve('aborted'), { once: true });
        });
      },
    };
    await expect(
      getExecutable(tool).execute({}, { toolCallId: 't-timeout' }),
    ).rejects.toThrow(/执行超时/);
    expect(toolSignal?.aborted).toBe(true);
  });

  it('外部取消 → 抛被用户取消', async () => {
    const controller = new AbortController();
    controller.abort();
    const tool: AnyAgentTool = {
      name: 'cancel_tool',
      description: 'cancel',
      parameters: {},
      execute: async () => 'unused',
      executeWithContext: async (_input, context) => new Promise<string>((resolve) => {
        context.signal?.addEventListener('abort', () => resolve('cancelled'), { once: true });
      }),
    };
    await expect(
      getExecutable(tool).execute({}, { toolCallId: 't-cancel', abortSignal: controller.signal }),
    ).rejects.toThrow(/被用户取消/);
  });

  it('正常完成 → 透传工具结果', async () => {
    const tool: AnyAgentTool = {
      name: 'ok_tool',
      description: 'ok',
      parameters: {},
      timeout: 1_000,
      execute: async () => 'done',
    };
    await expect(
      getExecutable(tool).execute({}, { toolCallId: 't-ok' }),
    ).resolves.toBe('done');
  });

  it('把对话标识注入工具执行上下文作为会话键', async () => {
    let toolSessionKey = '';
    const tool: AnyAgentTool = {
      name: 'session_tool',
      description: 'session',
      parameters: {},
      execute: async () => 'unused',
      executeWithContext: async (_input, context) => {
        toolSessionKey = context.sessionKey;
        return 'done';
      },
    };
    const set = createToolAdapter(
      [tool],
      undefined,
      undefined,
      'conversation-adapter',
    );
    const executable = set[tool.name] as unknown as ExecutableTool;
    await expect(
      executable.execute({}, { toolCallId: 't-session' }),
    ).resolves.toBe('done');
    expect(toolSessionKey).toBe('conversation-adapter');
  });
});
