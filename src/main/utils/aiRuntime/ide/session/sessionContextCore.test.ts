import { deriveCurrentView } from './sessionContextCore';
import type { SessionEntry } from './sessionEntriesCore';

describe('sessionContextCore.deriveCurrentView', () => {
  it('普通线性链：消息按分支顺序投影', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
    ];
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['a', 'b']);
    expect(view.items.map((i) => i.entryId)).toEqual(['m1', 'm2']);
  });

  it('compaction：firstKeptEntryId 之前折叠为摘要置顶', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'm3', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user', content: 'c' },
      { id: 'c1', parentId: 'm3', timestamp: 4, kind: 'compaction', summary: '摘要', firstKeptEntryId: 'm2', tokensBefore: 100 },
    ];
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['摘要', 'b', 'c']);
    expect(view.messages[0].meta).toBeDefined();
  });

  it('branch_summary：分叉点之后被摘要替换，新分支不含被弃消息', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'br', parentId: 'm1', timestamp: 3, kind: 'branch_summary', summary: '分叉摘要' },
      { id: 'm4', parentId: 'br', timestamp: 4, kind: 'message', role: 'user', content: 'd' },
    ];
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['a', '分叉摘要', 'd']);
  });

  it('reset_boundary：丢弃其之前全部', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'rb', parentId: 'm2', timestamp: 3, kind: 'reset_boundary' },
    ];
    const view = deriveCurrentView(entries);
    expect(view.messages).toEqual([]);
  });
});
