import { deriveCurrentView, deriveTranscriptView } from './sessionContextCore';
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

  it('compaction：firstKeptEntryId 未命中时按边界折叠（压缩不静默失效）', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'm3', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user', content: 'c' },
      { id: 'c1', parentId: 'm3', timestamp: 4, kind: 'compaction', summary: '摘要', firstKeptEntryId: 'ghost', tokensBefore: 100 },
    ];
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['摘要']);
  });
});

describe('sessionContextCore.deriveTranscriptView', () => {
  const withCompaction: SessionEntry[] = [
    { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
    { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
    { id: 'm3', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user', content: 'c' },
    { id: 'c1', parentId: 'm3', timestamp: 4, kind: 'compaction', summary: '摘要', firstKeptEntryId: 'm2', tokensBefore: 100 },
    { id: 'm4', parentId: 'c1', timestamp: 5, kind: 'message', role: 'assistant', content: 'd' },
  ];

  it('compaction 不折叠：压缩前消息全保留，摘要卡内联于压缩点', () => {
    const view = deriveTranscriptView(withCompaction);
    expect(view.messages.map((m) => m.content)).toEqual(['a', 'b', 'c', '摘要', 'd']);
    expect(view.messages[3].meta).toBeDefined();
    expect(view.items.map((i) => i.entryId)).toEqual(['m1', 'm2', 'm3', 'c1', 'm4']);
  });

  it('同一 entries 下全量视图比折叠视图多出被压缩区间', () => {
    expect(deriveTranscriptView(withCompaction).messages.length).toBeGreaterThan(
      deriveCurrentView(withCompaction).messages.length,
    );
  });

  it('branch_summary 不截断：分叉摘要卡内联，当前分支消息全保留', () => {
    // info 分叉点挂在 m2 之后，当前分支路径为 m1 → m2 → br → m4
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'br', parentId: 'm2', timestamp: 3, kind: 'branch_summary', summary: '分叉摘要' },
      { id: 'm4', parentId: 'br', timestamp: 4, kind: 'message', role: 'user', content: 'd' },
    ];
    const view = deriveTranscriptView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['a', 'b', '分叉摘要', 'd']);
    expect(view.items.map((i) => i.entryId)).toEqual(['m1', 'm2', 'br', 'm4']);
  });

  it('reset_boundary 不清空：边界前消息仍可见（全量视图不做丢弃）', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'rb', parentId: 'm2', timestamp: 3, kind: 'reset_boundary' },
    ];
    const view = deriveTranscriptView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['a', 'b']);
  });

  it('普通线性链：与折叠视图一致', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
    ];
    expect(deriveTranscriptView(entries).messages.map((m) => m.content)).toEqual(
      deriveCurrentView(entries).messages.map((m) => m.content),
    );
  });
});
