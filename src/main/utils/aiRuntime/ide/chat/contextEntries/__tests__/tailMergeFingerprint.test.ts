/**
 * 尾部合并回归：结构化历史不得被重复追加
 *
 * 覆盖线上形态：账本与出站视图本已同口径，但 mergeLegacyTail 以整条消息 JSON 指纹比对，
 * 结构化正文（tool-result 数组 / 图片引用 / 思考签名）经账本投影回消息后字节不等，
 * 于是整段历史被当作「账本外尾部」再次追加——发送视图因此多出重复消息，
 * 双向核验报 missing-entry 并停驻轮内裁剪。
 */
import type { ModelMessage } from 'ai';
import {
  buildStepRequestMessages,
  initEntryLedger,
  mergeLegacyTail,
} from '../sendPathWiring';
import { checkEntryConsistency } from '../entryConsistency';
import type { ContextEntry } from '../types';

/** 构造一条工具结果消息（结构化正文） */
function toolResultMessage(toolCallId: string, toolName: string, value: string): ModelMessage {
  return {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId,
        toolName,
        output: { type: 'text', value },
      },
    ],
  };
}

/** 构造带工具调用/结果的历史（与线上轮内形态一致） */
function buildStructuredHistory(): ModelMessage[] {
  return [
    { role: 'user', content: '开始' },
    {
      role: 'assistant',
      content: [{ type: 'tool-call', toolCallId: 'call-a', toolName: 'read', input: { path: 'a.ts' } }],
    },
    toolResultMessage('call-a', 'read', 'const a = 1;'),
    { role: 'assistant', content: '已读取 a.ts' },
    { role: 'user', content: '继续' },
  ];
}

/** 由历史初始化账本 */
function ledgerOf(history: readonly ModelMessage[]): ContextEntry[] {
  return initEntryLedger(history, 1_000);
}

describe('mergeLegacyTail · 结构化历史不重复追加', () => {
  it('账本已覆盖的历史不再作为尾部追加', () => {
    const history = buildStructuredHistory();
    const entries = ledgerOf(history);
    const derived = buildStepRequestMessages({ mode: 'entry', entries, legacyMessages: [] });
    expect(mergeLegacyTail(derived, history)).toEqual([]);
  });

  it('装配后的请求消息与历史条数一致（无重复追加）', () => {
    const history = buildStructuredHistory();
    const entries = ledgerOf(history);
    const assembled = buildStepRequestMessages({
      mode: 'entry',
      entries,
      legacyMessages: history,
    });
    expect(assembled).toHaveLength(history.length);
  });

  it('装配后账本与发送视图一致（无 missing-entry / order-mismatch）', () => {
    const history = buildStructuredHistory();
    const entries = ledgerOf(history);
    const assembled = buildStepRequestMessages({
      mode: 'entry',
      entries,
      legacyMessages: history,
    });
    const report = checkEntryConsistency(entries, assembled);
    expect(report.issues.filter((issue) => issue.code === 'missing-entry')).toHaveLength(0);
    expect(report.issues.filter((issue) => issue.code === 'order-mismatch')).toHaveLength(0);
  });

  it('工具结果 text/json 包装不同但底层文本一致时不重复追加', () => {
    const entries: ContextEntry[] = [
      {
        id: 'm1',
        parentId: null,
        timestamp: 1,
        version: 1,
        kind: 'message',
        role: 'tool',
        content: '{"type":"json","value":{"a":1}}',
        blocks: [
          {
            type: 'tool-result',
            toolCallId: 'call-a',
            toolName: 'read',
            output: { type: 'json', value: { a: 1 } },
          },
        ],
      },
    ];
    const legacy: ModelMessage[] = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-a',
            toolName: 'read',
            output: { type: 'text', value: '{"a":1}' },
          },
        ],
      },
    ];
    expect(mergeLegacyTail(buildStepRequestMessages({ mode: 'entry', entries, legacyMessages: [] }), legacy)).toEqual(
      [],
    );
  });

  it('真正的新尾部消息仍被追加（不因去重丢内容）', () => {
    const history = buildStructuredHistory();
    const entries = ledgerOf(history);
    const tail: ModelMessage[] = [
      ...history,
      { role: 'user', content: '继续生成' },
      toolResultMessage('call-b', 'read', 'const b = 2;'),
    ];
    const appended = mergeLegacyTail(
      buildStepRequestMessages({ mode: 'entry', entries, legacyMessages: [] }),
      tail,
    );
    expect(appended).toHaveLength(2);
    expect(appended[0]).toEqual({ role: 'user', content: '继续生成' });
  });
});
