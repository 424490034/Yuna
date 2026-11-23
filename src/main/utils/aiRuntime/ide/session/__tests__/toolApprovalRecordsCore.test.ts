// info 审批记录纯核单测：解析、回放、重复审批与陈旧记录判定

import type { SessionEntry } from '../sessionEntriesCore';
import {
  TOOL_APPROVAL_REQUESTED_TYPE,
  TOOL_APPROVAL_RESOLVED_TYPE,
  buildToolApprovalRequestedPayload,
  buildToolApprovalResolvedPayload,
  queryToolApprovalReplay,
  readToolApprovalRecords,
  replayToolApprovalRecords,
} from '../toolApprovalRecordsCore';

// info 构造 custom entry 包装审批载荷
function customEntry(input: {
  id: string;
  timestamp: number;
  data: unknown;
}): SessionEntry {
  return {
    id: input.id,
    parentId: null,
    timestamp: input.timestamp,
    kind: 'custom',
    data: input.data,
  };
}

// info 构造已请求记录
function requestedEntry(input: {
  id: string;
  approvalId: string;
  threadId?: string;
  toolName?: string;
  command?: string;
  requestedAt: number;
}): SessionEntry {
  return customEntry({
    id: input.id,
    timestamp: input.requestedAt,
    data: buildToolApprovalRequestedPayload({
      approvalId: input.approvalId,
      threadId: input.threadId ?? 'thread-1',
      toolName: input.toolName ?? 'run_command',
      ...(input.command ? { command: input.command } : {}),
      requestedAt: input.requestedAt,
    }),
  });
}

// info 构造已结算记录
function resolvedEntry(input: {
  id: string;
  approvalId: string;
  threadId?: string;
  toolName?: string;
  approved: boolean;
  outcome: 'approved' | 'denied' | 'cancelled' | 'timeout';
  reason?: string;
  resolvedAt: number;
}): SessionEntry {
  return customEntry({
    id: input.id,
    timestamp: input.resolvedAt,
    data: buildToolApprovalResolvedPayload({
      approvalId: input.approvalId,
      threadId: input.threadId ?? 'thread-1',
      toolName: input.toolName ?? 'run_command',
      approved: input.approved,
      outcome: input.outcome,
      ...(input.reason ? { reason: input.reason } : {}),
      resolvedAt: input.resolvedAt,
    }),
  });
}

describe('审批记录纯核', () => {
  it('请求与通过结算回放为 approved', () => {
    const entries = [
      requestedEntry({ id: 'e1', approvalId: 'ta-1', command: 'pnpm test', requestedAt: 1000 }),
      resolvedEntry({ id: 'e2', approvalId: 'ta-1', approved: true, outcome: 'approved', resolvedAt: 1200 }),
    ];

    const replay = replayToolApprovalRecords(readToolApprovalRecords(entries));

    expect(replay).toHaveLength(1);
    expect(replay[0]).toMatchObject({
      approvalId: 'ta-1',
      threadId: 'thread-1',
      toolName: 'run_command',
      command: 'pnpm test',
      status: 'approved',
      approved: true,
      requestedAt: 1000,
      resolvedAt: 1200,
      stale: false,
      duplicateRequests: 0,
      duplicateResolutions: 0,
    });
  });

  it('拒绝结算保留拒绝原因', () => {
    const entries = [
      requestedEntry({ id: 'e1', approvalId: 'ta-2', requestedAt: 1000 }),
      resolvedEntry({
        id: 'e2',
        approvalId: 'ta-2',
        approved: false,
        outcome: 'denied',
        reason: '用户拒绝',
        resolvedAt: 1100,
      }),
    ];

    const replay = replayToolApprovalRecords(readToolApprovalRecords(entries));

    expect(replay[0]).toMatchObject({
      status: 'denied',
      approved: false,
      reason: '用户拒绝',
    });
  });

  it('取消与超时保留各自终态', () => {
    const entries = [
      requestedEntry({ id: 'e1', approvalId: 'ta-cancel', requestedAt: 1000 }),
      resolvedEntry({
        id: 'e2',
        approvalId: 'ta-cancel',
        approved: false,
        outcome: 'cancelled',
        resolvedAt: 1100,
      }),
      requestedEntry({ id: 'e3', approvalId: 'ta-timeout', requestedAt: 2000 }),
      resolvedEntry({
        id: 'e4',
        approvalId: 'ta-timeout',
        approved: false,
        outcome: 'timeout',
        resolvedAt: 2100,
      }),
    ];

    const replay = replayToolApprovalRecords(readToolApprovalRecords(entries));

    expect(replay.map((item) => item.status)).toEqual(['cancelled', 'timeout']);
    expect(replay.every((item) => item.approved === false)).toBe(true);
  });

  it('重复请求与重复结算只保留首次结算', () => {
    const entries = [
      requestedEntry({ id: 'e1', approvalId: 'ta-dup', requestedAt: 1000 }),
      requestedEntry({ id: 'e2', approvalId: 'ta-dup', requestedAt: 1010 }),
      resolvedEntry({ id: 'e3', approvalId: 'ta-dup', approved: true, outcome: 'approved', resolvedAt: 1100 }),
      resolvedEntry({ id: 'e4', approvalId: 'ta-dup', approved: false, outcome: 'denied', resolvedAt: 1200 }),
    ];

    const replay = replayToolApprovalRecords(readToolApprovalRecords(entries));

    expect(replay).toHaveLength(1);
    expect(replay[0]).toMatchObject({
      status: 'approved',
      approved: true,
      duplicateRequests: 1,
      duplicateResolutions: 1,
    });
  });

  it('无请求的陈旧结算标记 stale 并保留结算字段', () => {
    const entries = [
      resolvedEntry({
        id: 'e1',
        approvalId: 'ta-stale',
        approved: false,
        outcome: 'denied',
        reason: '迟到结算',
        resolvedAt: 1200,
      }),
    ];

    const replay = replayToolApprovalRecords(readToolApprovalRecords(entries));

    expect(replay[0]).toMatchObject({
      approvalId: 'ta-stale',
      status: 'denied',
      approved: false,
      reason: '迟到结算',
      requestedAt: null,
      resolvedAt: 1200,
      stale: true,
    });
  });

  it('只有请求时回放为 pending', () => {
    const entries = [requestedEntry({ id: 'e1', approvalId: 'ta-pending', requestedAt: 1000 })];

    const replay = replayToolApprovalRecords(readToolApprovalRecords(entries));

    expect(replay[0]).toMatchObject({
      status: 'pending',
      approved: null,
      resolvedAt: null,
      stale: false,
    });
  });

  it('查询按状态、工具与陈旧标记过滤', () => {
    const entries = [
      requestedEntry({ id: 'e1', approvalId: 'ta-1', toolName: 'run_command', requestedAt: 1000 }),
      resolvedEntry({ id: 'e2', approvalId: 'ta-1', toolName: 'run_command', approved: true, outcome: 'approved', resolvedAt: 1100 }),
      requestedEntry({ id: 'e3', approvalId: 'ta-2', toolName: 'write_file', requestedAt: 2000 }),
      resolvedEntry({ id: 'e4', approvalId: 'ta-3', toolName: 'write_file', approved: false, outcome: 'denied', resolvedAt: 2100 }),
    ];
    const replay = replayToolApprovalRecords(readToolApprovalRecords(entries));

    expect(queryToolApprovalReplay(replay, { status: 'pending' })).toHaveLength(1);
    expect(queryToolApprovalReplay(replay, { toolName: 'run_command' })).toHaveLength(1);
    expect(queryToolApprovalReplay(replay, { staleOnly: true })).toHaveLength(1);
    expect(queryToolApprovalReplay(replay, { status: ['approved', 'denied'] })).toHaveLength(2);
    expect(queryToolApprovalReplay(replay, { approvalId: 'ta-2' })[0]?.toolName).toBe('write_file');
  });

  it('忽略非法载荷与未知类型', () => {
    const entries: SessionEntry[] = [
      customEntry({ id: 'bad-1', timestamp: 1, data: { type: TOOL_APPROVAL_REQUESTED_TYPE, approvalId: 'x' } }),
      customEntry({ id: 'bad-2', timestamp: 2, data: { type: TOOL_APPROVAL_RESOLVED_TYPE, approvalId: 'x' } }),
      customEntry({ id: 'unknown', timestamp: 3, data: { type: 'other' } }),
      { id: 'msg', parentId: null, timestamp: 4, kind: 'message', role: 'user', content: 'hi' },
    ];

    expect(readToolApprovalRecords(entries)).toHaveLength(0);
  });
});
