/**
 * observabilityRpcCore 测试 — 审批回放过滤、范围账本响应与错误收敛。
 */

import { aggregateUsageJournal } from '../../../../aiRuntime/ide/stats/usageJournalAggregate';
import type { ToolApprovalReplayEntry } from '../../../../aiRuntime/ide/session/toolApprovalRecordsCore';
import {
  dispatchObservabilityRpc,
  type ObservabilityRpcDeps,
  type ObservabilitySessionContext,
} from '../observabilityRpcCore';

/** 会话上下文测试数据 */
const CONTEXT: ObservabilitySessionContext = {
  root: 'D:/sessions',
  meta: { workspaceKey: 'D:/workspace', title: '测试会话', createdAt: 1 },
  threadId: 'thread-1',
};

/** 回放条目测试数据 */
function entries(): ToolApprovalReplayEntry[] {
  return [
    {
      approvalId: 'a1',
      threadId: 'thread-1',
      toolName: 'shell',
      requestedAt: 1,
      resolvedAt: 2,
      approved: true,
      status: 'approved',
      duplicateRequests: 0,
      duplicateResolutions: 0,
      stale: false,
    },
    {
      approvalId: 'a2',
      threadId: 'thread-1',
      toolName: 'write',
      requestedAt: 3,
      resolvedAt: 4,
      approved: false,
      status: 'denied',
      reason: '用户拒绝',
      duplicateRequests: 0,
      duplicateResolutions: 0,
      stale: false,
    },
  ];
}

/** 构造依赖替身 */
function createDeps(overrides: Partial<ObservabilityRpcDeps> = {}): ObservabilityRpcDeps {
  return {
    resolveSession: (threadId) => (threadId === 'thread-1' ? CONTEXT : null),
    loadApprovalReplay: async () => entries(),
    readUsageJournalRange: async () => ({
      available: true,
      aggregate: aggregateUsageJournal([]),
    }),
    ...overrides,
  };
}

describe('dispatchObservabilityRpc 审批回放', () => {
  it('按线程读取回放并应用工具名过滤', async () => {
    const resolveSession = jest.fn(() => CONTEXT);
    const response = await dispatchObservabilityRpc(
      { action: 'approvalReplay', payload: { threadId: 'thread-1', toolName: 'shell' } },
      createDeps({ resolveSession }),
    );

    expect(resolveSession).toHaveBeenCalledWith('thread-1');
    expect(response).toMatchObject({ ok: true });
    if (response.ok) {
      expect((response.data as { entries: ToolApprovalReplayEntry[] }).entries).toHaveLength(1);
    }
  });

  it('按状态过滤并支持数组状态', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'approvalReplay', payload: { threadId: 'thread-1', status: ['denied'] } },
      createDeps(),
    );

    expect(response.ok).toBe(true);
    if (response.ok) {
      const data = response.data as { entries: ToolApprovalReplayEntry[] };
      expect(data.entries.map((entry) => entry.approvalId)).toEqual(['a2']);
    }
  });

  it('缺少线程 id 返回 invalid-payload', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'approvalReplay', payload: {} },
      createDeps(),
    );
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('会话不存在返回 session-unavailable', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'approvalReplay', payload: { threadId: 'missing' } },
      createDeps(),
    );
    expect(response).toMatchObject({ ok: false, code: 'session-unavailable' });
  });

  it('非法状态返回 invalid-payload', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'approvalReplay', payload: { threadId: 'thread-1', status: 'nope' } },
      createDeps(),
    );
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('读取异常收敛为 domain-error', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'approvalReplay', payload: { threadId: 'thread-1' } },
      createDeps({
        loadApprovalReplay: async () => {
          throw new Error('disk failed');
        },
      }),
    );
    expect(response).toMatchObject({ ok: false, code: 'domain-error', error: 'disk failed' });
  });
});

describe('dispatchObservabilityRpc 用量账本范围', () => {
  it('返回范围内聚合与边界', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'usageJournalRange', payload: { fromMs: 10, toMs: 20 } },
      createDeps(),
    );

    expect(response).toMatchObject({ ok: true });
    if (response.ok) {
      expect(response.data).toMatchObject({ fromMs: 10, toMs: 20 });
    }
  });

  it('非法范围返回 invalid-payload', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'usageJournalRange', payload: { fromMs: 20, toMs: 10 } },
      createDeps(),
    );
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('统计关闭返回 usage-statistics-disabled', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'usageJournalRange', payload: { fromMs: 10, toMs: 20 } },
      createDeps({
        readUsageJournalRange: async () => ({ available: false, reason: 'disabled' }),
      }),
    );
    expect(response).toMatchObject({ ok: false, code: 'usage-statistics-disabled' });
  });

  it('缺少数据目录返回 usage-directory-missing', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'usageJournalRange', payload: { fromMs: 10, toMs: 20 } },
      createDeps({
        readUsageJournalRange: async () => ({ available: false, reason: 'no-directory' }),
      }),
    );
    expect(response).toMatchObject({ ok: false, code: 'usage-directory-missing' });
  });
});

describe('dispatchObservabilityRpc 入参', () => {
  it('缺少动作返回 invalid-request', async () => {
    const response = await dispatchObservabilityRpc({}, createDeps());
    expect(response).toMatchObject({ ok: false, code: 'invalid-request' });
  });

  it('负载不是对象返回 invalid-request', async () => {
    const response = await dispatchObservabilityRpc(
      { action: 'approvalReplay', payload: 'nope' },
      createDeps(),
    );
    expect(response).toMatchObject({ ok: false, code: 'invalid-request' });
  });

  it('未知动作返回 unknown-action', async () => {
    const response = await dispatchObservabilityRpc({ action: 'nope' }, createDeps());
    expect(response).toMatchObject({ ok: false, code: 'unknown-action' });
  });
});
