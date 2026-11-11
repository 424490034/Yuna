/**
 * 会话回放数据剥离核心单测（空闲判定 / 配置解析 / 最新轮保护 / 三处承载同步剥离 / 畸形行）
 */
import {
  isSessionStripIdle,
  planSessionStrip,
  resolveSessionStripConfig,
  stripRecordReplayData,
  type SessionStripLine,
} from './sessionStripCore';

/** 构造结构化助手载荷 */
function envelope(options: { signature?: string; redactedData?: string; encrypted?: string }): string {
  return JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts: [{ type: 'text', text: '答案' }],
    reasoning: [
      {
        text: options.redactedData ? '' : '思考',
        ...(options.signature ? { signature: options.signature, model: 'claude-x' } : {}),
        ...(options.redactedData ? { redactedData: options.redactedData } : {}),
        ...(options.encrypted ? { encrypted_content: options.encrypted } : {}),
        step: 0,
      },
    ],
  });
}

/** 构造 assistant 消息记录（含顶层、raw、blocks 三处回放态） */
function assistantRecord(input: {
  id: string;
  parentId?: string | null;
  signature?: string;
  redactedData?: string;
  encrypted?: string;
}): Record<string, unknown> {
  const content = envelope(input);
  const blocks = [
    {
      type: 'thinking',
      text: '思考',
      ...(input.signature ? { signature: input.signature } : {}),
      ...(input.redactedData ? { redactedData: input.redactedData } : {}),
      ...(input.encrypted ? { encrypted_content: input.encrypted } : {}),
    },
  ];
  const parts = [
    {
      type: 'reasoning',
      text: '思考',
      providerOptions: {
        anthropic: {
          ...(input.signature ? { signature: input.signature } : {}),
          ...(input.redactedData ? { redactedData: input.redactedData } : {}),
          cacheControl: { type: 'ephemeral' },
        },
        google: { thoughtSignature: 'gemini-sig' },
      },
    },
  ];
  return {
    id: input.id,
    parentId: input.parentId ?? null,
    timestamp: 1000,
    kind: 'message',
    role: 'assistant',
    content,
    blocks,
    parts,
    raw: { id: input.id, role: 'assistant', content, blocks, parts },
  };
}

/** 构造工具结果记录 */
function toolRecord(input: { id: string; parentId: string }): Record<string, unknown> {
  return {
    id: input.id,
    parentId: input.parentId,
    timestamp: 1000,
    kind: 'message',
    role: 'tool',
    content: '工具结果',
  };
}

/** 由记录构造计划行 */
function lineOf(index: number, record: unknown): SessionStripLine {
  const text = JSON.stringify(record);
  return { index, record, byteLength: Buffer.byteLength(text, 'utf-8') };
}

/** 判定字符串是否仍含回放态标记 */
function hasReplayState(text: string): boolean {
  return (
    text.includes('"signature"')
    || text.includes('"redactedData"')
    || text.includes('"encrypted_content"')
    || text.includes('"cacheControl"')
    || text.includes('"thoughtSignature"')
  );
}

describe('会话回放剥离配置', () => {
  it('缺省关闭、30 天、干跑', () => {
    expect(resolveSessionStripConfig()).toEqual({ enabled: false, idleDays: 30, apply: false });
    expect(resolveSessionStripConfig({ agent: {} })).toEqual({ enabled: false, idleDays: 30, apply: false });
  });

  it('读取设置域并过滤非法值', () => {
    expect(
      resolveSessionStripConfig({ agent: { sessionStrip: { enabled: true, idleDays: 7, apply: true } } }),
    ).toEqual({ enabled: true, idleDays: 7, apply: true });
    expect(
      resolveSessionStripConfig({ agent: { sessionStrip: { enabled: true, idleDays: -1, apply: 'yes' } } }),
    ).toEqual({ enabled: true, idleDays: 30, apply: false });
  });
});

describe('空闲天数判定', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = 100 * day;

  it('29 天未达阈值、30 天达到阈值', () => {
    expect(isSessionStripIdle({ mtimeMs: now - 29 * day, now })).toBe(false);
    expect(isSessionStripIdle({ mtimeMs: now - 30 * day, now })).toBe(true);
  });

  it('自定义阈值生效', () => {
    expect(isSessionStripIdle({ mtimeMs: now - 7 * day, now, idleDays: 7 })).toBe(true);
    expect(isSessionStripIdle({ mtimeMs: now - 6 * day, now, idleDays: 7 })).toBe(false);
  });
});

describe('单条记录剥离', () => {
  it('顶层 / blocks / parts / raw 四处同步剥离', () => {
    const record = assistantRecord({ id: 'a1', signature: 'sig-1', redactedData: 'blob-1' });
    const result = stripRecordReplayData(record);
    expect(result.changed).toBe(true);
    expect(result.counts.signature).toBeGreaterThan(0);
    expect(result.counts.redacted).toBeGreaterThan(0);
    expect(result.counts.controls).toBeGreaterThan(0);
    expect(hasReplayState(JSON.stringify(record))).toBe(false);
    // 正文保留，脱敏密文已移除
    const raw = record.raw as { content: string };
    expect(raw.content).toContain('答案');
    expect(raw.content).not.toContain('blob-1');
  });

  it('加密思考密文 encrypted_content 被移除', () => {
    const record = assistantRecord({ id: 'a2', encrypted: 'enc-1' });
    const result = stripRecordReplayData(record);
    expect(result.changed).toBe(true);
    expect(result.counts.encrypted).toBeGreaterThan(0);
    expect(JSON.stringify(record)).not.toContain('enc-1');
  });

  it('非 assistant 记录与解析失败记录不动', () => {
    const tool = toolRecord({ id: 't1', parentId: 'a1' });
    expect(stripRecordReplayData(tool).changed).toBe(false);
    expect(stripRecordReplayData(undefined).changed).toBe(false);
    expect(stripRecordReplayData('plain text').changed).toBe(false);
  });

  it('纯文本 assistant 内容不被改写', () => {
    const record = {
      id: 'a3',
      timestamp: 1,
      kind: 'message',
      role: 'assistant',
      content: '普通文本回复',
    };
    expect(stripRecordReplayData(record).changed).toBe(false);
    expect(record.content).toBe('普通文本回复');
  });
});

describe('剥离计划', () => {
  it('最新轮保护：末条 assistant 及其后连续 tool 结果保留', () => {
    const first = assistantRecord({ id: 'a1', signature: 'sig-old' });
    const second = assistantRecord({ id: 'a2', parentId: 'a1', signature: 'sig-new' });
    const tool = toolRecord({ id: 't1', parentId: 'a2' });
    const lines = [
      { index: 0, record: { v: 1 }, byteLength: 10 },
      lineOf(1, first),
      lineOf(2, second),
      lineOf(3, tool),
    ];
    const plan = planSessionStrip({ lines, branchIds: ['a1', 'a2', 't1'] });
    expect([...plan.keepLines].sort()).toEqual([2, 3]);
    expect([...plan.stripLines]).toEqual([1]);
    expect(plan.records).toBe(1);
    expect(plan.strippedBytes).toBeGreaterThan(0);
  });

  it('非最新轮全部剥离，缺省按文件顺序判定最新轮', () => {
    const first = assistantRecord({ id: 'a1', signature: 'sig-old' });
    const second = assistantRecord({ id: 'a2', parentId: 'a1', signature: 'sig-new' });
    const plan = planSessionStrip({ lines: [lineOf(1, first), lineOf(2, second)] });
    expect([...plan.stripLines]).toEqual([1]);
    expect([...plan.keepLines]).toEqual([2]);
  });

  it('畸形行（解析失败）不进入剥离集合', () => {
    const first = assistantRecord({ id: 'a1', signature: 'sig-old' });
    const second = assistantRecord({ id: 'a2', parentId: 'a1', signature: 'sig-new' });
    const lines = [
      { index: 0, record: undefined, byteLength: 7 },
      lineOf(1, first),
      { index: 2, record: undefined, byteLength: 11 },
      lineOf(3, second),
    ];
    const plan = planSessionStrip({ lines });
    expect(plan.stripLines.has(0)).toBe(false);
    expect(plan.stripLines.has(2)).toBe(false);
    expect([...plan.stripLines]).toEqual([1]);
  });

  it('无回放态时 records 为 0', () => {
    const plain = {
      id: 'a1',
      timestamp: 1,
      kind: 'message',
      role: 'assistant',
      content: '普通文本回复',
    };
    const plan = planSessionStrip({ lines: [lineOf(1, plain)] });
    expect(plan.records).toBe(0);
    expect(plan.stripLines.size).toBe(0);
  });
});
