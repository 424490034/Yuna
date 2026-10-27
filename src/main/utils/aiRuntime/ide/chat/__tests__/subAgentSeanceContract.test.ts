/**
 * 只读聚焦会话契约单测 — 冷复活策略保持与任务视图数据面
 * 覆盖：只读记录冷复活强制携带只读委派类型（策略恢复后仍生效）、
 * 非只读记录零回归、任务视图/快照的只读标记透传
 */

import { reviveSubagentWithDeps } from '../subagentReviveService';
import type { SubagentInitRecord } from '../subagentInitCore';
import { createSubAgentRegistry, toSubAgentTaskView } from '../subAgentCore';

/** 构造冷恢复初始记录 */
function makeRecord(overrides: Partial<SubagentInitRecord> = {}): SubagentInitRecord {
  return {
    version: 1,
    threadId: 'thread-1',
    agentId: 'ta-1',
    createdAt: 1,
    updatedAt: 1,
    status: 'running',
    task: '继续整理仓库发现',
    subagentType: 'seance',
    workspaceRoot: '/ws',
    ...overrides,
  };
}

describe('reviveSubagentWithDeps 只读聚焦会话契约', () => {
  it('只读记录冷复活：派发强制携带只读委派类型且结果携带只读标记', async () => {
    // 捕获派发输入（校验策略在恢复链路被真实消费）
    const captured: { input: Record<string, unknown> | null } = { input: null };
    const result = await reviveSubagentWithDeps({
      record: makeRecord(),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (input: Record<string, unknown>) => {
              captured.input = input;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => undefined,
      },
    });
    expect(result.ok).toBe(true);
    expect(captured.input?.subagentType).toBe('seance');
    expect(result.readOnly).toBe(true);
  });

  it('非只读记录冷复活：派发输入保持原样且无只读标记（零回归）', async () => {
    // 捕获派发输入
    const captured: { input: Record<string, unknown> | null } = { input: null };
    const result = await reviveSubagentWithDeps({
      record: makeRecord({ subagentType: 'explore' }),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (input: Record<string, unknown>) => {
              captured.input = input;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => undefined,
      },
    });
    expect(result.ok).toBe(true);
    expect(captured.input?.subagentType).toBe('explore');
    expect(result.readOnly).toBeUndefined();
  });

  it('无委派类型记录冷复活：不注入只读委派类型', async () => {
    // 捕获派发输入
    const captured: { input: Record<string, unknown> | null } = { input: null };
    await reviveSubagentWithDeps({
      record: makeRecord({ subagentType: undefined }),
      deps: {
        tools: {
          TaskCreate: {
            execute: async (input: Record<string, unknown>) => {
              captured.input = input;
              return 'task created: ta-2';
            },
          },
        },
        listTaskIds: () => ['ta-1'],
        markResumed: async () => undefined,
      },
    });
    expect(captured.input?.subagentType).toBeUndefined();
  });
});

describe('只读标记数据面', () => {
  it('任务视图透传只读标记（供查询工具与渲染层数据面）', () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('thread-1', '聚焦只读探查');
    task.readOnly = true;
    const view = toSubAgentTaskView(task);
    expect(view.readOnly).toBe(true);
  });

  it('普通任务视图不携带只读标记键', () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('thread-1', '普通执行任务');
    const view = toSubAgentTaskView(task);
    expect(view.readOnly).toBeUndefined();
  });

  it('只读标记随快照持久化（重启恢复后仍可查询）', () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('thread-1', '聚焦只读探查');
    task.readOnly = true;
    const snapshot = registry.snapshot();
    const restored = createSubAgentRegistry();
    restored.restore(snapshot);
    const revived = restored.get(task.id);
    expect(revived?.readOnly).toBe(true);
  });
});
