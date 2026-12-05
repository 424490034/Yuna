// info 审批记录接入单测：现有审批链事件、取消/超时/重复结算与落盘

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  abortInteractionWaitersForThread,
  resolveToolApproval,
  setToolApprovalRecordObserver,
  waitToolApproval,
  type ToolApprovalRecordEvent,
} from '../agentInteractionCore';
import {
  installToolApprovalRecordHost,
  type ToolApprovalAuditInput,
} from '../../session/toolApprovalRecordHost';
import { loadToolApprovalReplay } from '../../session/toolApprovalRecordsStore';
import type { SessionThreadMeta } from '../../session/sessionStoreCore';

// info 等待审批卡 id 出现（同步 emit 后直接读取）
function emittedApprovalId(emitted: { approvalId: string }[]): string {
  const first = emitted[0];
  if (!first) {
    throw new Error('审批请求未下发');
  }
  return first.approvalId;
}

describe('审批记录接入现有审批链', () => {
  let events: ToolApprovalRecordEvent[] = [];

  beforeEach(() => {
    events = [];
    setToolApprovalRecordObserver((event) => events.push(event));
  });

  afterEach(() => {
    setToolApprovalRecordObserver(null);
  });

  it('通过路径记录请求与通过结算', async () => {
    const controller = new AbortController();
    const emitted: { approvalId: string }[] = [];
    const promise = waitToolApproval({
      threadId: 'rec-approved',
      signal: controller.signal,
      emit: (request) => emitted.push(request),
      toolName: 'run_command',
      command: 'pnpm test',
    });

    expect(events[0]).toMatchObject({
      phase: 'requested',
      threadId: 'rec-approved',
      toolName: 'run_command',
      command: 'pnpm test',
    });

    expect(resolveToolApproval(emittedApprovalId(emitted), true)).toBe(true);
    await expect(promise).resolves.toBe(true);

    expect(events[1]).toMatchObject({
      phase: 'resolved',
      threadId: 'rec-approved',
      toolName: 'run_command',
      approved: true,
      outcome: 'approved',
    });
  });

  it('拒绝路径记录 denied 且只结算一次（重复审批幂等）', async () => {
    const controller = new AbortController();
    const emitted: { approvalId: string }[] = [];
    const promise = waitToolApproval({
      threadId: 'rec-denied',
      signal: controller.signal,
      emit: (request) => emitted.push(request),
      toolName: 'write_file',
      path: 'src/a.ts',
    });

    const approvalId = emittedApprovalId(emitted);
    expect(resolveToolApproval(approvalId, false)).toBe(true);
    expect(resolveToolApproval(approvalId, true)).toBe(false);
    await expect(promise).resolves.toBe(false);

    const resolved = events.filter((event) => event.phase === 'resolved');
    expect(resolved).toHaveLength(1);
    expect(resolved[0]).toMatchObject({
      approvalId,
      approved: false,
      outcome: 'denied',
    });
  });

  it('轮次中止将等待中的审批记录为 cancelled', async () => {
    const controller = new AbortController();
    const promise = waitToolApproval({
      threadId: 'rec-abort',
      signal: controller.signal,
      emit: () => {},
      toolName: 'run_command',
      command: 'rm -rf build',
    });

    controller.abort();
    await expect(promise).resolves.toBe(false);

    expect(events[1]).toMatchObject({
      phase: 'resolved',
      outcome: 'cancelled',
      approved: false,
    });
  });

  it('决策超时将等待中的审批记录为 timeout', async () => {
    const controller = new AbortController();
    const promise = waitToolApproval({
      threadId: 'rec-timeout',
      signal: controller.signal,
      emit: () => {},
      toolName: 'run_command',
      command: 'sleep 10',
      decisionTimeoutMs: 5,
    });

    await expect(promise).resolves.toBe(false);

    expect(events[1]).toMatchObject({
      phase: 'resolved',
      outcome: 'timeout',
      approved: false,
    });
  });

  it('中止交互等待器同样记录 cancelled', async () => {
    const controller = new AbortController();
    const promise = waitToolApproval({
      threadId: 'rec-abort-waiters',
      signal: controller.signal,
      emit: () => {},
      toolName: 'write_file',
      path: 'src/b.ts',
    });

    abortInteractionWaitersForThread('rec-abort-waiters');
    await expect(promise).resolves.toBe(false);

    expect(events[1]).toMatchObject({
      phase: 'resolved',
      outcome: 'cancelled',
      approved: false,
    });
  });

  it('宿主同时向审批审计数据面输出账本片段', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tool-approval-audit-'));
    const threadId = 'rec-audit';
    const meta: SessionThreadMeta = { workspaceKey: 'ws', title: '审批审计', createdAt: 1000 };
    const audit: ToolApprovalAuditInput[] = [];
    const host = installToolApprovalRecordHost({
      resolveContext: (id) => (id === threadId ? { root, meta } : null),
      audit: (input) => audit.push(input),
    });

    try {
      const controller = new AbortController();
      const emitted: { approvalId: string }[] = [];
      const promise = waitToolApproval({
        threadId,
        signal: controller.signal,
        emit: (request) => emitted.push(request),
        toolName: 'run_command',
        command: 'pnpm test',
      });
      resolveToolApproval(emittedApprovalId(emitted), true);
      await expect(promise).resolves.toBe(true);
      await host.flush();

      expect(audit).toHaveLength(2);
      expect(audit[0]).toMatchObject({
        record: {
          toolCallId: emittedApprovalId(emitted),
          toolName: 'run_command',
          requestReason: 'pnpm test',
        },
      });
      expect(audit[0]?.sessionFile).toContain(path.join('ws', `${threadId}.jsonl`));
      expect(audit[0]?.folder).toBe(path.dirname(audit[0]?.sessionFile ?? ''));
      expect(audit[1]).toMatchObject({
        record: {
          toolCallId: emittedApprovalId(emitted),
          approved: true,
        },
      });
      expect(typeof audit[1]?.record.resolvedAt).toBe('number');
    } finally {
      host.dispose();
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('宿主把审批事件落盘为可回放的会话记录', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tool-approval-host-'));
    const threadId = 'rec-host';
    const meta: SessionThreadMeta = { workspaceKey: 'ws', title: '审批宿主', createdAt: 1000 };
    const host = installToolApprovalRecordHost({
      resolveContext: (id) => (id === threadId ? { root, meta } : null),
    });

    try {
      const controller = new AbortController();
      const emitted: { approvalId: string }[] = [];
      const promise = waitToolApproval({
        threadId,
        signal: controller.signal,
        emit: (request) => emitted.push(request),
        toolName: 'run_command',
        command: 'pnpm lint',
      });
      resolveToolApproval(emittedApprovalId(emitted), true);
      await expect(promise).resolves.toBe(true);
      await host.flush();

      const replay = await loadToolApprovalReplay({ root, meta, threadId });
      expect(replay).toHaveLength(1);
      expect(replay[0]).toMatchObject({
        approvalId: emittedApprovalId(emitted),
        toolName: 'run_command',
        command: 'pnpm lint',
        status: 'approved',
        approved: true,
      });
    } finally {
      host.dispose();
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
