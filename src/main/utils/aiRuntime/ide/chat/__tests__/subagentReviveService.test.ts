/**
 * 子代理冷恢复执行核心单测。
 */

import { reviveSubagentWithDeps } from '../subagentReviveService';
import type { SubagentInitRecord } from '../subagentInitCore';

/** 构造记录 */
function makeRecord(overrides: Partial<SubagentInitRecord> = {}): SubagentInitRecord {
  return {
    version: 1,
    threadId: 'thread-1',
    agentId: 'ta-1',
    createdAt: 1,
    updatedAt: 1,
    status: 'running',
    task: '继续整理仓库',
    subagentType: 'explore',
    workspaceRoot: '/ws',
    ...overrides,
  };
}

describe('reviveSubagentWithDeps', () => {
  it('派发新任务并回写 resumed 与新任务 id', async () => {
    const tasks = ['ta-1'];
    const resumed: Array<{ record: SubagentInitRecord; taskId?: string }> = [];
    let receivedPrompt = '';
    const result = await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (input: Record<string, unknown>) => {
              receivedPrompt = String(input.prompt);
              tasks.push('ta-2');
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => [...tasks],
        markResumed: async (record, taskId) => {
          resumed.push({ record, taskId });
        },
      },
    });
    expect(result).toEqual({ ok: true, taskId: 'ta-2' });
    expect(receivedPrompt).toBe('继续整理仓库');
    expect(resumed[0]?.taskId).toBe('ta-2');
  });

  it('按调用模型随冷恢复重派回传', async () => {
    let receivedModel: unknown;
    await reviveSubagentWithDeps({
      record: makeRecord({ model: 'provider/model-1' }),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (input: Record<string, unknown>) => {
              receivedModel = input.model;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => undefined,
      },
    });
    expect(receivedModel).toBe('provider/model-1');
  });

  it('provider 钉住随冷恢复重派回传', async () => {
    let receivedPin: unknown;
    await reviveSubagentWithDeps({
      record: makeRecord({
        providerPin: { providerKey: 'provider-a', vendorId: 'vendor-x', modelId: 'model-a' },
      }),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (input: Record<string, unknown>) => {
              receivedPin = input.providerPin;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => undefined,
      },
    });
    expect(receivedPin).toEqual({
      providerKey: 'provider-a',
      vendorId: 'vendor-x',
      modelId: 'model-a',
    });
  });

  it('记录缺省按调用模型时不额外传参', async () => {
    let receivedModel: unknown = 'sentinel';
    await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (input: Record<string, unknown>) => {
              receivedModel = input.model;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => undefined,
      },
    });
    expect(receivedModel).toBeUndefined();
  });

  it('存在转录时携带上次进度续跑', async () => {
    let receivedPrompt = '';
    const result = await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (input: Record<string, unknown>) => {
              receivedPrompt = String(input.prompt);
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        readTranscript: async () => '已完成步骤 A；下一步 B',
        markResumed: async () => undefined,
      },
    });
    expect(result.ok).toBe(true);
    expect(receivedPrompt).toContain('继续整理仓库');
    expect(receivedPrompt).toContain('已完成步骤 A');
  });

  it('恢复父任务关联：沿用原 TaskCreate 调用 id', async () => {
    let receivedToolCallId = '';
    const result = await reviveSubagentWithDeps({
      record: makeRecord({ parentToolCallId: 'call-parent-1' }),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (_input: Record<string, unknown>, options: { toolCallId: string }) => {
              receivedToolCallId = options.toolCallId;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => undefined,
      },
    });
    expect(result.ok).toBe(true);
    expect(receivedToolCallId).toBe('call-parent-1');
  });

  it('旧记录缺少父调用 id 时降级为恢复专用 id', async () => {
    let receivedToolCallId = '';
    await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (_input: Record<string, unknown>, options: { toolCallId: string }) => {
              receivedToolCallId = options.toolCallId;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => undefined,
      },
    });
    expect(receivedToolCallId).toBe('restore-ta-1');
  });

  it('转录只剩孤立结果时不重派（防重复执行）', async () => {
    let executed = false;
    const result = await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: {
        tools: {
          TaskCreate: {
            execute: async () => {
              executed = true;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        readTranscript: async () => '[result] run_command success=true',
        markResumed: async () => undefined,
      },
    });
    expect(result).toEqual({ ok: false, error: '转录无可续跑内容' });
    expect(executed).toBe(false);
  });

  it('转录仅工具簿记（未见过 assistant 产出）时不携带进度续跑', async () => {
    let executed = false;
    const result = await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: {
        tools: {
          TaskCreate: {
            execute: async () => {
              executed = true;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        readTranscript: async () =>
          '[tool] read_file {"path":"a"}\n[result] read_file success=true',
        markResumed: async () => undefined,
      },
    });
    // info 未见过 assistant 消息产出：无可打捞进度，拒绝续跑（防重复执行副作用）
    expect(result).toEqual({ ok: false, error: '转录无可续跑内容' });
    expect(executed).toBe(false);
  });

  it('TaskCreate 缺失或返回 error 时不回写', async () => {    const missing = await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: { tools: {}, listTaskIds: () => [], markResumed: async () => undefined },
    });
    expect(missing.ok).toBe(false);

    let marked = false;
    const failed = await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: {
        tools: { TaskCreate: { execute: async () => 'error: spawn denied' } },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => {
          marked = true;
        },
      },
    });
    expect(failed).toEqual({ ok: false, error: 'error: spawn denied' });
    expect(marked).toBe(false);
  });

  it('执行抛错收敛为失败原因', async () => {
    const result = await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: {
        tools: {
          TaskCreate: {
            execute: async () => {
              throw new Error('model unavailable');
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => undefined,
      },
    });
    expect(result).toEqual({ ok: false, error: 'model unavailable' });
  });
});
