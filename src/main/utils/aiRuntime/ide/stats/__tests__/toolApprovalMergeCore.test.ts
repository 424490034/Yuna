/**
 * @jest-environment node
 */
// info toolApprovalMergeCore 测试：审批片段按 (sessionFile, toolCallId) 跨批次合并、非空覆盖、false 决议保留

import {
  mergeToolApprovalRecordPair,
  mergeToolApprovalRecords,
  normalizeToolApprovalRecord,
  normalizeToolApprovalRecords,
  type ToolApprovalRecord,
} from '../toolApprovalMergeCore';

/** 构造审批记录 */
function record(overrides: Partial<ToolApprovalRecord> = {}): ToolApprovalRecord {
  return {
    toolCallId: 'call-1',
    sessionFile: '/sessions/a.jsonl',
    folder: '/sessions',
    toolName: 'shell',
    ...overrides,
  };
}

describe('normalizeToolApprovalRecord', () => {
  it('保留有效字段并丢弃非法时间/布尔', () => {
    const normalized = normalizeToolApprovalRecord({
      toolCallId: ' call-1 ',
      sessionFile: '/sessions/a.jsonl',
      folder: '/sessions',
      toolName: 'shell',
      requestedAt: 10,
      approved: false,
      resolvedAt: -1,
      resolveReason: '  ',
    });
    expect(normalized).toEqual({
      toolCallId: 'call-1',
      sessionFile: '/sessions/a.jsonl',
      folder: '/sessions',
      toolName: 'shell',
      requestedAt: 10,
      approved: false,
    });
  });

  it('缺主键或非对象返回 null', () => {
    expect(normalizeToolApprovalRecord({ toolCallId: ' ', sessionFile: 'x' })).toBeNull();
    expect(normalizeToolApprovalRecord({ toolCallId: 'x' })).toBeNull();
    expect(normalizeToolApprovalRecord(null)).toBeNull();
    expect(normalizeToolApprovalRecord([])).toBeNull();
  });

  it('数组规范化去重并合并同主键片段', () => {
    const normalized = normalizeToolApprovalRecords([
      { toolCallId: 'call-1', sessionFile: 'a', folder: 'f', toolName: 'shell', requestedAt: 1 },
      { toolCallId: 'call-1', sessionFile: 'a', folder: 'f', toolName: 'shell', approved: true },
      { toolCallId: 'bad' },
      'oops',
    ]);
    expect(normalized).toEqual([
      {
        toolCallId: 'call-1',
        sessionFile: 'a',
        folder: 'f',
        toolName: 'shell',
        requestedAt: 1,
        approved: true,
      },
    ]);
  });
});

describe('mergeToolApprovalRecordPair', () => {
  it('requested 与 resolved 片段合并且后到非空覆盖', () => {
    const merged = mergeToolApprovalRecordPair(
      record({ requestedAt: 100, requestReason: '需要写文件' }),
      record({ approved: false, resolvedAt: 200, resolveReason: '拒绝', folder: '', toolName: 'unknown' }),
    );
    expect(merged).toMatchObject({
      requestedAt: 100,
      requestReason: '需要写文件',
      approved: false,
      resolvedAt: 200,
      resolveReason: '拒绝',
      folder: '/sessions',
      toolName: 'shell',
    });
  });
});

describe('mergeToolApprovalRecords', () => {
  it('跨批次按主键合并且保留已有顺序', () => {
    const existing = [
      record({ toolCallId: 'call-1', requestedAt: 1 }),
      record({ toolCallId: 'call-2', requestedAt: 2 }),
    ];
    const incoming = [
      record({ toolCallId: 'call-2', approved: true, resolvedAt: 3 }),
      record({ toolCallId: 'call-3', requestedAt: 4 }),
    ];
    const merged = mergeToolApprovalRecords(existing, incoming);
    expect(merged.map((item) => item.toolCallId)).toEqual(['call-1', 'call-2', 'call-3']);
    expect(merged[1]).toMatchObject({ requestedAt: 2, approved: true, resolvedAt: 3 });
  });
});
