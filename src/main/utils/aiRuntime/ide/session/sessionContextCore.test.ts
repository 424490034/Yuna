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

  it('branch_summary 空摘要且零丢弃时不生成压缩卡', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'br', parentId: 'm2', timestamp: 3, kind: 'branch_summary', summary: '' },
      { id: 'm4', parentId: 'br', timestamp: 4, kind: 'message', role: 'user', content: 'edited' },
    ];
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['a', 'b', 'edited']);
    expect(view.messages.some((m) => Boolean((m.meta as { compaction?: unknown } | undefined)?.compaction))).toBe(false);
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

  it('死路告警与压缩后 token 数从 entry 重建（快照丢失也可还原）', () => {
    const entries = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      {
        id: 'c1',
        parentId: 'm2',
        timestamp: 3,
        kind: 'compaction',
        summary: '摘要',
        firstKeptEntryId: 'm2',
        tokensBefore: 100,
        tokensAfter: 95,
        warning: '压缩后仍贴近阈值',
        method: 'summary',
      },
    ] as unknown as SessionEntry[];

    const collapsed = deriveCurrentView(entries).messages[0]?.meta as
      | { compaction?: { deadEndWarning?: string } }
      | undefined;
    expect(collapsed?.compaction?.deadEndWarning).toBe('压缩后仍贴近阈值');

    // info 全量视图：压缩卡位于压缩点（不一定是首条），按 meta 定位
    const fullCard = deriveTranscriptView(entries).messages.find(
      (m) => (m.meta as { compaction?: unknown } | undefined)?.compaction,
    );
    const full = fullCard?.meta as { compaction?: { deadEndWarning?: string } } | undefined;
    expect(full?.compaction?.deadEndWarning).toBe('压缩后仍贴近阈值');
  });

  it('无 warning 的压缩卡片不携带 deadEndWarning（不写空字段）', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'c1', parentId: 'm2', timestamp: 3, kind: 'compaction', summary: '摘要', firstKeptEntryId: 'm2', tokensBefore: 100 },
    ];
    const meta = deriveCurrentView(entries).messages[0]?.meta as
      | { compaction?: { deadEndWarning?: string } }
      | undefined;
    expect(meta?.compaction?.deadEndWarning).toBeUndefined();
  });

  it('全量视图：仅最新一次压缩显示真实摘要，历史压缩渲染占位', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'c1', parentId: 'm2', timestamp: 3, kind: 'compaction', summary: '第一轮摘要正文', firstKeptEntryId: 'm2', tokensBefore: 100 },
      { id: 'm3', parentId: 'c1', timestamp: 4, kind: 'message', role: 'user', content: 'c' },
      { id: 'c2', parentId: 'm3', timestamp: 5, kind: 'compaction', summary: '第二轮摘要正文', firstKeptEntryId: 'm3', tokensBefore: 90 },
    ];
    const view = deriveTranscriptView(entries);
    const cards = view.messages.filter(
      (m) => (m.meta as { compaction?: unknown } | undefined)?.compaction,
    );
    expect(cards).toHaveLength(2);
    // info 最新一次压缩保留真实摘要
    const latest = cards[cards.length - 1];
    expect(latest?.content).toBe('第二轮摘要正文');
    expect((latest?.meta as { compaction?: { superseded?: boolean } }).compaction?.superseded).toBe(false);
    // info 历史压缩降级为占位（正文不重复占用体积）
    const older = cards[0];
    expect(older?.content).toBe('');
    expect((older?.meta as { compaction?: { superseded?: boolean } }).compaction?.superseded).toBe(true);
  });

  it('全量视图：单次压缩仍显示真实摘要（非历史压缩不降级）', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'c1', parentId: 'm1', timestamp: 2, kind: 'compaction', summary: '唯一摘要', firstKeptEntryId: 'm1', tokensBefore: 100 },
    ];
    const view = deriveTranscriptView(entries);
    const card = view.messages.find((m) => (m.meta as { compaction?: unknown } | undefined)?.compaction);
    expect(card?.content).toBe('唯一摘要');
    expect((card?.meta as { compaction?: { superseded?: boolean } }).compaction?.superseded).toBe(false);
  });
});
