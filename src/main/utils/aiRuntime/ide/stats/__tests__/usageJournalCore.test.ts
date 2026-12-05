/**
 * usageJournalCore 测试：记录规范化、序列化往返、损坏行与空数据解析
 */

import {
  normalizeUsageJournalRecord,
  parseUsageJournalLine,
  parseUsageJournalText,
  serializeUsageJournalRecord,
} from '../usageJournalCore';

describe('usageJournalCore', () => {
  it('规范化有效记录并保留可选字段', () => {
    const record = normalizeUsageJournalRecord({
      at: 1000,
      modelId: 'model-a',
      providerId: 'provider-a',
      api: 'anthropic-messages',
      threadId: 'thread-1',
      purpose: 'title',
      callId: 'call-1',
      usageKey: 'title:abc',
      input: 12,
      output: 3,
      cacheRead: 4,
      cacheWrite: 1,
      totalTokens: 20,
      costTotal: 0.02,
      durationMs: 800,
      ttftMs: 120,
      failed: true,
      errorMessage: 'boom',
    });
    expect(record).toEqual({
      at: 1000,
      modelId: 'model-a',
      providerId: 'provider-a',
      api: 'anthropic-messages',
      threadId: 'thread-1',
      purpose: 'title',
      callId: 'call-1',
      usageKey: 'title:abc',
      input: 12,
      output: 3,
      cacheRead: 4,
      cacheWrite: 1,
      totalTokens: 20,
      costTotal: 0.02,
      durationMs: 800,
      ttftMs: 120,
      failed: true,
      errorMessage: 'boom',
    });
  });

  it('缺 at 视为损坏，缺 modelId 归入 unknown', () => {
    expect(normalizeUsageJournalRecord({ modelId: 'm' })).toBeNull();
    expect(normalizeUsageJournalRecord({ at: Number.NaN, modelId: 'm' })).toBeNull();
    expect(normalizeUsageJournalRecord(null)).toBeNull();
    expect(normalizeUsageJournalRecord([1, 2, 3])).toBeNull();
    expect(normalizeUsageJournalRecord({ at: 1, modelId: '  ' })).toEqual({
      at: 1,
      modelId: 'unknown',
    });
  });

  it('丢弃非法数值与空文本字段', () => {
    const record = normalizeUsageJournalRecord({
      at: 1,
      modelId: 'm',
      input: -1,
      output: Number.POSITIVE_INFINITY,
      costTotal: -0.2,
      purpose: '   ',
      api: '',
    });
    expect(record).toEqual({ at: 1, modelId: 'm' });
  });

  it('序列化与单行解析往返一致', () => {
    const record = { at: 5, modelId: 'm', input: 1, output: 2, purpose: 'title' };
    const line = serializeUsageJournalRecord(record);
    expect(parseUsageJournalLine(line)).toEqual(record);
  });

  it('空行忽略、损坏行跳过并计数', () => {
    const text = [
      serializeUsageJournalRecord({ at: 1, modelId: 'a' }),
      '',
      '{not-json',
      '[]',
      serializeUsageJournalRecord({ at: 2, modelId: 'b', input: 3 }),
      '   ',
    ].join('\n');
    const result = parseUsageJournalText(text);
    expect(result.records).toEqual([
      { at: 1, modelId: 'a' },
      { at: 2, modelId: 'b', input: 3 },
    ]);
    expect(result.corruptLines).toBe(2);
  });

  it('空数据解析为空结果', () => {
    expect(parseUsageJournalText('')).toEqual({ records: [], corruptLines: 0 });
    expect(parseUsageJournalLine('   ')).toBeNull();
  });

  it('保留 aiuNano=0 并丢弃非法值', () => {
    expect(normalizeUsageJournalRecord({ at: 1, modelId: 'm', aiuNano: 0 })).toEqual({
      at: 1,
      modelId: 'm',
      aiuNano: 0,
    });
    for (const invalid of [-1, Number.NaN, '12', Number.POSITIVE_INFINITY]) {
      expect(normalizeUsageJournalRecord({ at: 1, modelId: 'm', aiuNano: invalid })).toEqual({
        at: 1,
        modelId: 'm',
      });
    }
  });

  it('规范化工具审批片段并按主键去重合并', () => {
    const record = normalizeUsageJournalRecord({
      at: 1,
      modelId: 'm',
      toolApprovals: [
        {
          toolCallId: 'call-1',
          sessionFile: '/s/a.jsonl',
          folder: '/s',
          toolName: 'shell',
          requestedAt: 10,
        },
        {
          toolCallId: 'call-1',
          sessionFile: '/s/a.jsonl',
          folder: '/s',
          toolName: 'shell',
          approved: false,
          resolvedAt: 20,
        },
        { toolCallId: 'bad' },
      ],
    });
    expect(record?.toolApprovals).toEqual([
      {
        toolCallId: 'call-1',
        sessionFile: '/s/a.jsonl',
        folder: '/s',
        toolName: 'shell',
        requestedAt: 10,
        approved: false,
        resolvedAt: 20,
      },
    ]);
  });

  it('代理来源归一：大小写空白、未知/空/null 与原始值保留', () => {
    expect(normalizeUsageJournalRecord({ at: 1, modelId: 'm', agentType: ' Advisor ' })).toEqual({
      at: 1,
      modelId: 'm',
      agentType: 'advisor',
    });
    expect(normalizeUsageJournalRecord({ at: 1, modelId: 'm', agentType: 'scout' })).toEqual({
      at: 1,
      modelId: 'm',
      agentType: 'unknown',
      agentTypeRaw: 'scout',
    });
    expect(normalizeUsageJournalRecord({ at: 1, modelId: 'm', agentType: '' })).toEqual({
      at: 1,
      modelId: 'm',
      agentType: 'unknown',
    });
    expect(normalizeUsageJournalRecord({ at: 1, modelId: 'm', agentType: null })).toEqual({
      at: 1,
      modelId: 'm',
      agentType: 'unknown',
    });
    expect(normalizeUsageJournalRecord({ at: 1, modelId: 'm' })?.agentType).toBeUndefined();
  });

  it('脏代理来源序列化后解析仍保留原始值', () => {
    const line = serializeUsageJournalRecord({
      at: 1,
      modelId: 'm',
      agentType: 'unknown',
      agentTypeRaw: 'scout',
    });
    expect(parseUsageJournalLine(line)).toEqual({
      at: 1,
      modelId: 'm',
      agentType: 'unknown',
      agentTypeRaw: 'scout',
    });
  });
});
