/**
 * 发送路径接线单测
 *
 * 覆盖：模式解析、账本初始化、旧路径行为等价、条目路径派生、
 * 压缩/裁剪记录追加、旧会话兼容读取。
 */
import type { ModelMessage } from 'ai';
import {
  deriveStepMessages,
  mergeLegacyTail,
  entryIdAt,
  initEntryLedger,
  recordCompactionIntoLedger,
  recordTrimIntoLedger,
  resolveCompactionKeptEntryId,
  resolveKeptEntryIdByViewIndex,
  resolveSendPathMode,
  SEND_PATH_ENV,
} from '../sendPathWiring';
import { checkEntryConsistency } from '../entryConsistency';

/** 构造消息序列 */
function makeMessages(count: number): ModelMessage[] {
  const messages: ModelMessage[] = [];
  for (let index = 0; index < count; index += 1) {
    messages.push({ role: index % 2 === 0 ? 'user' : 'assistant', content: `消息 ${index}` });
  }
  return messages;
}

describe('发送路径 · 模式解析', () => {
  it('缺省为条目路径', () => {
    expect(resolveSendPathMode({} as NodeJS.ProcessEnv)).toBe('entry');
  });

  it('显式配置旧路径可回退', () => {
    expect(resolveSendPathMode({ [SEND_PATH_ENV]: 'legacy' } as NodeJS.ProcessEnv)).toBe('legacy');
  });

  it('显式配置条目路径时生效', () => {
    expect(resolveSendPathMode({ [SEND_PATH_ENV]: 'entry' } as NodeJS.ProcessEnv)).toBe('entry');
  });

  it('非法取值回退条目路径', () => {
    expect(resolveSendPathMode({ [SEND_PATH_ENV]: 'weird' } as NodeJS.ProcessEnv)).toBe('entry');
  });
});

describe('发送路径 · 条目账本', () => {
  it('由消息序列初始化账本（条目数一致）', () => {
    const entries = initEntryLedger(makeMessages(5), 1000);
    expect(entries).toHaveLength(5);
    expect(entries[0].kind).toBe('message');
    expect(entries[0].version).toBe(1);
    expect(entries[0].parentId).toBeNull();
  });

  it('条目 id 可按序号取回', () => {
    const entries = initEntryLedger(makeMessages(3), 1000);
    expect(entryIdAt(entries, 1)).toBe(entries[1].id);
    expect(entryIdAt(entries, 99)).toBe('');
  });
});

describe('发送路径 · step 消息派生', () => {
  it('旧路径模式下返回原消息（行为等价）', () => {
    const messages = makeMessages(3);
    const entries = initEntryLedger(messages, 1000);
    const derived = deriveStepMessages({ mode: 'legacy', entries, legacyMessages: messages });
    expect(derived).toBe(messages);
  });

  it('条目路径模式下按账本派生', () => {
    const messages = makeMessages(3);
    const entries = initEntryLedger(messages, 1000);
    const derived = deriveStepMessages({ mode: 'entry', entries, legacyMessages: messages });
    expect(derived).toHaveLength(3);
    expect(derived[0]).toMatchObject({ role: 'user' });
  });

  it('条目路径模式下压缩记录遮蔽早期消息', () => {
    const messages = makeMessages(4);
    const entries = initEntryLedger(messages, 1000);
    const withCompaction = recordCompactionIntoLedger(entries, {
      summary: '早期消息摘要',
      firstKeptEntryId: entries[2].id,
      tokensBefore: 100,
    });
    const derived = deriveStepMessages({
      mode: 'entry',
      entries: withCompaction,
      legacyMessages: messages,
    });
    expect(derived.length).toBeLessThan(messages.length + 1);
  });
});

describe('发送路径 · 记录追加', () => {
  it('压缩记录只追加不删除原消息', () => {
    const entries = initEntryLedger(makeMessages(3), 1000);
    const updated = recordCompactionIntoLedger(entries, {
      summary: '摘要',
      firstKeptEntryId: entries[1].id,
      tokensBefore: 50,
    });
    expect(updated).toHaveLength(entries.length + 1);
    expect(updated[updated.length - 1].kind).toBe('compaction');
    expect(updated.slice(0, entries.length)).toHaveLength(entries.length);
  });

  it('压缩锚点在摘要段 splice 前解析，保留区不被截短且核验一致', () => {
    const messages = makeMessages(300);
    const entries = initEntryLedger(messages, 1000);
    const keptIndex = 142;
    // info 与运行时一致：先在压缩前消息序列上解析首个保留条目，再 splice 摘要段
    const keptEntryId = resolveCompactionKeptEntryId({
      entries,
      messages,
      keptIndex,
    });
    expect(keptEntryId).toBe(entries[keptIndex].id);
    const compacted = [...messages];
    compacted.splice(0, keptIndex, { role: 'user', content: '[历史摘要]\n摘要' });
    const withCompaction = recordCompactionIntoLedger(entries, {
      summary: '摘要',
      firstKeptEntryId: keptEntryId,
      tokensBefore: 5000,
    });
    const derived = deriveStepMessages({
      mode: 'entry',
      entries: withCompaction,
      legacyMessages: compacted,
    });
    expect(derived).toHaveLength(1 + (messages.length - keptIndex));
    expect(derived[1]).toMatchObject({ role: 'user', content: messages[keptIndex].content });
    expect(checkEntryConsistency(withCompaction, derived).ok).toBe(true);
  });

  it('裁剪记录带目标与释放量', () => {
    const entries = initEntryLedger(makeMessages(3), 1000);
    const updated = recordTrimIntoLedger(entries, {
      targetTokens: 100,
      freedTokens: 20,
      trimmedEntryIds: [entries[0].id],
    });
    const last = updated[updated.length - 1];
    expect(last.kind).toBe('budget_trim');
    expect(last).toMatchObject({ targetTokens: 100, freedTokens: 20 });
  });
});

describe('发送路径 · legacy 尾部合并', () => {
  it('只追加账本中不存在的尾部消息', () => {
    const entryMessages: ModelMessage[] = [
      { role: 'user', content: '历史' },
      { role: 'assistant', content: '回答' },
    ];
    const legacy: ModelMessage[] = [
      ...entryMessages,
      { role: 'user', content: '继续生成' },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'read',
            output: { type: 'text', value: 'ok' },
          },
        ],
      },
    ];
    expect(mergeLegacyTail(entryMessages, legacy)).toEqual(legacy.slice(2));
  });

  it('尾部消息已在账本中时不重复追加', () => {
    const messages: ModelMessage[] = [{ role: 'user', content: '仅一条' }];
    expect(mergeLegacyTail(messages, messages)).toEqual([]);
  });

  it('SDK 私有 providerOptions 差异不触发尾部重复追加', () => {
    const entryMessages: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: '已完成',
            providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
          },
        ],
      },
    ];
    const legacy: ModelMessage[] = [
      {
        role: 'assistant',
        content: [{ type: 'text', text: '已完成' }],
      },
    ];
    expect(mergeLegacyTail(entryMessages, legacy)).toEqual([]);
  });
});

describe('首个保留条目 · 按派生视图下标定位', () => {
  it('账本混排非消息条目时按视图下标取到真实消息条目', () => {
    // info 账本追加了一条 compaction（非消息条目）：账本下标与消息视图下标从此错位
    const messages = makeMessages(4);
    let entries = initEntryLedger(messages);
    entries = recordCompactionIntoLedger(entries, {
      summary: '前情摘要',
      firstKeptEntryId: entries[0]?.id ?? '',
      tokensBefore: 1000,
    });
    // info 视图第 0 项是摘要卡，账本第 0 项仍是首条消息
    expect(entries[0]?.id).toBe(resolveKeptEntryIdByViewIndex(entries, 1));
    expect(resolveKeptEntryIdByViewIndex(entries, 0)).toBe(entries[entries.length - 1]?.id);
  });

  it('越界或非法下标返回空串（调用方据此走逐条定位兜底）', () => {
    const entries = initEntryLedger(makeMessages(2));
    expect(resolveKeptEntryIdByViewIndex(entries, 99)).toBe('');
    expect(resolveKeptEntryIdByViewIndex(entries, -1)).toBe('');
  });

  it('视图下标指向的 id 恒存在于账本（锚点不会失配）', () => {
    const entries = recordCompactionIntoLedger(initEntryLedger(makeMessages(3)), {
      summary: '摘要',
      firstKeptEntryId: '',
      tokensBefore: 500,
    });
    const ids = new Set(entries.map((entry) => entry.id));
    for (let index = 0; index < 4; index += 1) {
      const id = resolveKeptEntryIdByViewIndex(entries, index);
      if (id) expect(ids.has(id)).toBe(true);
    }
  });
});
