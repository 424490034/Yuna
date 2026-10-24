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
  resolveSendPathMode,
  SEND_PATH_ENV,
} from '../sendPathWiring';
import { readLegacySessionEntries } from '../../../session/legacySessionCompatCore';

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

describe('旧会话兼容', () => {
  it('既有条目可迁移为内核条目', () => {
    const result = readLegacySessionEntries([
      { id: 'e1', timestamp: 1, kind: 'message', role: 'user', content: '你好' },
      { id: 'e2', timestamp: 2, kind: 'label', label: '标签' },
    ]);
    expect(result.degraded).toBe(false);
    expect(result.migratedCount).toBe(2);
    expect(result.entries[0].version).toBe(1);
  });

  it('非法条目被丢弃且计数可见', () => {
    const result = readLegacySessionEntries([
      { id: 'e1', timestamp: 1, kind: 'message', role: 'user', content: '你好' },
      { nonsense: true },
    ]);
    expect(result.droppedCount).toBe(1);
    expect(result.migratedCount).toBe(1);
  });

  it('空会话读出空条目且不降级', () => {
    const result = readLegacySessionEntries([]);
    expect(result.degraded).toBe(false);
    expect(result.entries).toEqual([]);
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
});
