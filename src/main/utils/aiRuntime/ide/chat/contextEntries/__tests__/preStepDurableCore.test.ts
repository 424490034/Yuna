/**
 * preStepDurableCore 单测：pre-step sourced 注入消息的事件构造、事件还原、
 * 锚点回放、工具结果后插入与 source 还原指纹。
 */
import type { ModelMessage } from 'ai';
import { buildPreStepHistory, preStepMessageFingerprint } from '../preStepLedgerCore';
import { initEntryLedger } from '../sendPathWiring';
import {
  PRE_STEP_ANCHOR_EVENT_TYPE,
  buildDurablePreStepEvents,
  buildDurablePreStepPreservedMap,
  extractDurablePreStepMessages,
  indexDurablePreStepMessages,
  insertDurableAfterToolResults,
  isSourcedPreStepMessage,
  resolveDurablePreStepAnchor,
  takeDurablePreStepEntries,
  toDurablePreStepModelMessage,
} from '../preStepDurableCore';

// info 工作区指令基线消息（与官方插件 createUserMessage 形状一致）
const BASELINE_SOURCE = {
  kind: 'agent-instructions',
  form: 'instructions',
  baseline: true,
  baselineIdentity: '{"projectRoot":"D:/ws"}',
  changes: [],
};
const BASELINE_RAW = {
  id: 'u-baseline-1',
  role: 'user',
  content: [{ type: 'text', text: '<system-reminder>\n工作区规则正文\n</system-reminder>' }],
  source: BASELINE_SOURCE,
};
// info 增量指令消息（嵌套规则刷新）
const UPDATE_RAW = {
  id: 'u-baseline-2',
  role: 'user',
  content: [{ type: 'text', text: '<system-reminder>\n子目录规则正文\n</system-reminder>' }],
  source: {
    kind: 'agent-instructions',
    form: 'instructions',
    changes: [{ action: 'set', scope: 'sub', path: 'sub/AGENTS.md' }],
  },
};

describe('isSourcedPreStepMessage', () => {
  it('只识别带非 user source 的 user 注入消息', () => {
    expect(isSourcedPreStepMessage(BASELINE_RAW)).toBe(true);
    expect(isSourcedPreStepMessage({ ...BASELINE_RAW, source: { kind: 'user' } })).toBe(false);
    expect(isSourcedPreStepMessage({ ...BASELINE_RAW, source: undefined })).toBe(false);
    expect(isSourcedPreStepMessage({ ...BASELINE_RAW, id: '' })).toBe(false);
    expect(isSourcedPreStepMessage({ role: 'assistant', id: 'a1', content: 'x', source: { kind: 'x' } })).toBe(false);
    expect(isSourcedPreStepMessage(null)).toBe(false);
  });
});

describe('resolveDurablePreStepAnchor', () => {
  it('普通用户输入后锚定持久用户消息 id', () => {
    expect(
      resolveDurablePreStepAnchor({
        lastInputMessage: { role: 'user', content: '你好' },
        lastUserMessageId: 'msg-u-1',
      }),
    ).toEqual({ afterMessageId: 'msg-u-1' });
  });

  it('工具步末尾有 tool-result 时锚定最后一个工具调用 id', () => {
    const toolMessage = {
      role: 'tool',
      content: [
        { type: 'tool-result', toolCallId: 'call-1', output: {} },
        { type: 'tool-result', toolCallId: 'call-2', output: {} },
      ],
    };
    expect(
      resolveDurablePreStepAnchor({
        lastInputMessage: toolMessage,
        lastUserMessageId: 'msg-u-1',
      }),
    ).toEqual({ afterToolCallId: 'call-2' });
  });

  it('取不到用户 id 时返回空锚点由基线首用户回退消费', () => {
    expect(resolveDurablePreStepAnchor({ lastInputMessage: { role: 'user', content: 'x' } })).toEqual({});
  });
});

describe('buildDurablePreStepEvents', () => {
  it('构造官方 user/message（append）与锚点事件，忽略非 sourced/重复消息', () => {
    const drafts = buildDurablePreStepEvents(
      [
        BASELINE_RAW,
        BASELINE_RAW,
        { role: 'user', content: '普通插件提示无 source', id: 'plain-1' },
        UPDATE_RAW,
      ],
      { afterMessageId: 'msg-u-1' },
    );
    expect(drafts).toEqual([
      {
        type: 'user/message',
        data: {
          id: BASELINE_RAW.id,
          role: 'user',
          content: BASELINE_RAW.content,
          source: BASELINE_RAW.source,
        },
        surfaceOp: 'append',
      },
      {
        type: PRE_STEP_ANCHOR_EVENT_TYPE,
        data: { messageId: BASELINE_RAW.id, afterMessageId: 'msg-u-1' },
      },
      {
        type: 'user/message',
        data: {
          id: UPDATE_RAW.id,
          role: 'user',
          content: UPDATE_RAW.content,
          source: UPDATE_RAW.source,
        },
        surfaceOp: 'append',
      },
      {
        type: PRE_STEP_ANCHOR_EVENT_TYPE,
        data: { messageId: UPDATE_RAW.id, afterMessageId: 'msg-u-1' },
      },
    ]);
  });
});

describe('extractDurablePreStepMessages', () => {
  it('从事件日志还原带锚点的 sourced 消息与纯文本投影', () => {
    const drafts = buildDurablePreStepEvents(
      [BASELINE_RAW, UPDATE_RAW],
      { afterMessageId: 'msg-u-1' },
    );
    const entries = extractDurablePreStepMessages(drafts);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      messageId: BASELINE_RAW.id,
      anchor: { afterMessageId: 'msg-u-1' },
      text: '<system-reminder>\n工作区规则正文\n</system-reminder>',
    });
    expect(entries[0]?.raw.source).toEqual(BASELINE_SOURCE);
    expect(entries[0]?.raw.content).toEqual(BASELINE_RAW.content);
    expect('source' in toDurablePreStepModelMessage(entries[0]!)).toBe(false);
  });

  it('缺少锚点事件的历史基线回退到首用户之后', () => {
    const entries = extractDurablePreStepMessages([
      { type: 'user/message', data: BASELINE_RAW },
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.anchor).toEqual({ afterFirstUser: true });
  });

  it('忽略普通用户 source、无锚点非基线消息与重复 id', () => {
    const drafts = buildDurablePreStepEvents([BASELINE_RAW], { afterToolCallId: 'call-1' });
    const entries = extractDurablePreStepMessages([
      ...drafts,
      ...drafts,
      { type: 'user/message', data: { ...BASELINE_RAW, id: 'normal', source: { kind: 'user' } } },
      {
        type: 'user/message',
        data: { ...UPDATE_RAW, id: 'orphan' },
      },
    ]);
    expect(entries.map((entry) => entry.messageId)).toEqual([BASELINE_RAW.id]);
    expect(entries[0]?.anchor).toEqual({ afterToolCallId: 'call-1' });
  });
});

describe('回放索引与工具结果后插入', () => {
  it('按消息 id 与工具调用 id 分桶，重复 content/source 仅插入一次', () => {
    const entries = extractDurablePreStepMessages([
      ...buildDurablePreStepEvents([BASELINE_RAW], { afterMessageId: 'msg-u-1' }),
      ...buildDurablePreStepEvents([UPDATE_RAW], { afterToolCallId: 'call-1' }),
      // info 同 content/source 的重复事件（不同 id）模拟插件重插兜底
      ...buildDurablePreStepEvents([{ ...UPDATE_RAW, id: 'u-baseline-3' }], {
        afterToolCallId: 'call-2',
      }),
    ]);
    const index = indexDurablePreStepMessages(entries);
    expect(index.byMessageId.get('msg-u-1')).toHaveLength(1);
    expect(index.byToolCallId.get('call-1')).toHaveLength(1);
    const seen = new Set<string>();
    const built: ModelMessage[] = [
      { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1' }] as never },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call-1', output: {} }] as never },
    ];
    const inserted = insertDurableAfterToolResults(built, index, seen);
    expect(inserted).toHaveLength(3);
    expect(inserted[2]).toMatchObject({ role: 'user', content: expect.stringContaining('子目录规则正文') });
    // info call-2 桶内同内容更新已被 seen 去重，不再二次插入
    const again = insertDurableAfterToolResults(
      [{ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call-2', output: {} }] as never }],
      index,
      seen,
    );
    expect(again).toHaveLength(1);
    expect(takeDurablePreStepEntries(index.byToolCallId.get('call-2'), seen)).toEqual([]);
  });
});

describe('fingerprint 与 source 还原闭环', () => {
  it('回放纯文本消息与原始 content blocks 指纹一致，可还原 source 给 pre-step', () => {
    const entries = extractDurablePreStepMessages(
      buildDurablePreStepEvents([BASELINE_RAW], { afterMessageId: 'msg-u-1' }),
    );
    const entry = entries[0]!;
    const modelMessage = toDurablePreStepModelMessage(entry);
    expect(preStepMessageFingerprint(modelMessage)).toBe(
      preStepMessageFingerprint({ role: 'user', content: BASELINE_RAW.content }),
    );
    const preserved = buildDurablePreStepPreservedMap(entries);
    const ledger = initEntryLedger(
      [{ role: 'user', content: '你好' }, modelMessage, { role: 'assistant', content: '在的' }],
      1000,
    );
    const history = buildPreStepHistory(ledger, preserved) as Array<Record<string, unknown>>;
    expect(history).toHaveLength(3);
    expect(history[1]).toEqual({
      role: 'user',
      content: BASELINE_RAW.content,
      source: BASELINE_SOURCE,
    });
    // info 宿主发送视图剥离 source 时正文与原始一致
    expect(history[0]).toEqual({ role: 'user', content: '你好' });
  });
});
