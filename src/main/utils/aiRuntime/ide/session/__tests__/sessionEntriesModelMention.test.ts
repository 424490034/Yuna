import type { SessionEntry } from '../sessionEntriesCore';
import { entriesToMessages, isSessionEntry, readModelMentions } from '../sessionEntriesCore';

/** 构造合法的模型提及授权条目 */
function mentionEntry(
  id: string,
  agent: string,
  selector: string,
  name: string,
): SessionEntry {
  return { id, parentId: null, timestamp: 1, kind: 'model_mention', agent, selector, name };
}

describe('model_mention 条目形状守卫', () => {
  it('完整载荷通过 isSessionEntry', () => {
    expect(isSessionEntry(mentionEntry('e1', 'm1', 'ocm-acct1-claude-opus-4-5', 'Claude Opus 4.5'))).toBe(true);
  });

  it('伪名非 m+数字 判非法', () => {
    const entry = { id: 'e1', parentId: null, timestamp: 1, kind: 'model_mention', agent: 'wrong', selector: 's', name: 'n' };
    expect(isSessionEntry(entry)).toBe(false);
  });

  it('缺 selector 或 name 判非法', () => {
    expect(
      isSessionEntry({ id: 'e1', parentId: null, timestamp: 1, kind: 'model_mention', agent: 'm1', name: 'n' }),
    ).toBe(false);
    expect(
      isSessionEntry({ id: 'e1', parentId: null, timestamp: 1, kind: 'model_mention', agent: 'm1', selector: 's' }),
    ).toBe(false);
  });
});

describe('model_mention 条目持久化与回放', () => {
  it('JSON 序列化往返后仍可回放（落盘形状）', () => {
    const entry = mentionEntry('e1', 'm1', 'ocm-acct1-claude-opus-4-5', 'Claude Opus 4.5');
    const restored = JSON.parse(JSON.stringify(entry)) as unknown;
    expect(isSessionEntry(restored)).toBe(true);
    expect(readModelMentions([restored as SessionEntry])).toEqual([
      { agent: 'm1', selector: 'ocm-acct1-claude-opus-4-5', name: 'Claude Opus 4.5' },
    ]);
  });

  it('回放按分支正序取首现：agent 与 selector 均去重', () => {
    const entries: SessionEntry[] = [
      mentionEntry('e1', 'm1', 'sel-a', 'A'),
      // info 同 agent 不同 selector：agent 已占用，跳过
      mentionEntry('e2', 'm1', 'sel-b', 'B'),
      // info 同 selector 不同 agent：selector 已占用，跳过
      mentionEntry('e3', 'm2', 'sel-a', 'A2'),
      mentionEntry('e4', 'm2', 'sel-c', 'C'),
    ];
    expect(readModelMentions(entries)).toEqual([
      { agent: 'm1', selector: 'sel-a', name: 'A' },
      { agent: 'm2', selector: 'sel-c', name: 'C' },
    ]);
  });

  it('磁盘脏数据形状非法条目被跳过', () => {
    const entries: Array<Record<string, unknown>> = [
      { id: 'e1', parentId: null, timestamp: 1, kind: 'model_mention', agent: 'wrong', selector: 's', name: 'n' },
      { id: 'e2', parentId: null, timestamp: 2, kind: 'model_mention', agent: 'm1', selector: 3, name: 'n' },
      { id: 'e3', parentId: null, timestamp: 3, kind: 'model_mention', agent: 'm1', selector: 's' },
      mentionEntry('e4', 'm1', 'sel-a', 'A') as unknown as Record<string, unknown>,
    ];
    expect(readModelMentions(entries as unknown as SessionEntry[])).toEqual([
      { agent: 'm1', selector: 'sel-a', name: 'A' },
    ]);
  });

  it('消息投影忽略 model_mention 条目', () => {
    const entries: SessionEntry[] = [
      { id: 'e0', parentId: null, timestamp: 0, kind: 'message', role: 'user', content: 'hi' },
      // info 授权条目挂在消息链上（parentId 指向 e0），不进消息投影
      { ...mentionEntry('e1', 'm1', 'sel-a', 'A'), parentId: 'e0' },
    ];
    expect(entriesToMessages(entries).map((m) => m.content)).toEqual(['hi']);
  });
});

describe('缺旧条目兼容', () => {
  it('无 model_mention 的历史会话回放为空', () => {
    const entries: SessionEntry[] = [
      { id: 'e1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'e2', parentId: 'e1', timestamp: 2, kind: 'model_change', modelId: 'm-x' },
      { id: 'e3', parentId: 'e2', timestamp: 3, kind: 'model_usage' },
    ];
    expect(readModelMentions(entries)).toEqual([]);
  });

  it('空序列回放为空', () => {
    expect(readModelMentions([])).toEqual([]);
  });
});
