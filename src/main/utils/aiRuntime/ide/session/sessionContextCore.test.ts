import {
  collectArchivedMessageIds,
  deriveCurrentView,
  deriveTranscriptView,
  mergeHydratedThreadMessages,
} from './sessionContextCore';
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

  it('compaction：锚点失配兜底保留全部现有消息并置顶摘要卡（不放大丢失）', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'm3', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user', content: 'c' },
      { id: 'c1', parentId: 'm3', timestamp: 4, kind: 'compaction', summary: '摘要', firstKeptEntryId: 'ghost', tokensBefore: 100 },
    ];
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['摘要', 'a', 'b', 'c']);
    expect(view.items[0].entryId).toBe('c1');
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

  it('compaction 锚点失配：全量视图卡片计数按失配口径（覆盖 0 条，全部保留）', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
      { id: 'c1', parentId: 'm2', timestamp: 3, kind: 'compaction', summary: '摘要', firstKeptEntryId: 'ghost', tokensBefore: 100 },
    ];
    const view = deriveTranscriptView(entries);
    const card = view.messages.find((m) => (m.meta as { compaction?: unknown } | undefined)?.compaction);
    const meta = card?.meta as { compaction?: { compressedCount?: number; keptCount?: number } } | undefined;
    expect(meta?.compaction?.compressedCount).toBe(0);
    expect(meta?.compaction?.keptCount).toBe(2);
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

  it('branch_summary 投影携带来源与详情（分支摘要卡数据源）', () => {
    // info 真实分叉 entry：parentId 即来源分支，details 为可选详情
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'br', parentId: 'm1', timestamp: 2, kind: 'branch_summary', summary: '分叉摘要', details: '分叉详情' },
    ];
    const card = deriveTranscriptView(entries).messages.find(
      (m) => (m.meta as { branchSummary?: unknown } | undefined)?.branchSummary,
    );
    const meta = card?.meta as
      | { branchSummary?: { fromId?: string; summary?: string; details?: string } }
      | undefined;
    expect(meta?.branchSummary).toEqual({ fromId: 'm1', summary: '分叉摘要', details: '分叉详情' });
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

/** hydrate 合并：JSONL 权威视图与内存快照的分歧合并（超集判定吸收为纯采纳） */
describe('sessionContextCore.mergeHydratedThreadMessages', () => {
  it('JSONL 滞后：快照独有且未归档的消息保留不丢（视图为快照前缀）', () => {
    const current = [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }];
    const view = [{ id: 'm1' }, { id: 'm2' }];
    const merged = mergeHydratedThreadMessages(current, view, new Set());
    expect(merged.messages).toEqual([{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }]);
    expect(merged.snapshotOnlyCount).toBe(1);
    expect(merged.archivedCount).toBe(0);
    expect(merged.appendedCount).toBe(1);
    // info 合并结果与快照序列一致：无需覆盖，不判变更
    expect(merged.changed).toBe(false);
  });

  it('JSONL 折叠领先：快照消息已被归档折叠出视图时不复活（采纳视图）', () => {
    const current = [{ id: 'm1' }, { id: 'm2' }];
    const view = [{ id: 'c1' }, { id: 'm2' }];
    const merged = mergeHydratedThreadMessages(current, view, new Set(['m1']));
    expect(merged.messages).toEqual([{ id: 'c1' }, { id: 'm2' }]);
    expect(merged.snapshotOnlyCount).toBe(1);
    expect(merged.archivedCount).toBe(1);
    expect(merged.appendedCount).toBe(0);
    expect(merged.changed).toBe(true);
  });

  it('混合分歧：归档不复活与滞后追加同时分流', () => {
    const current = [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }, { id: 'a4' }];
    const view = [{ id: 'card' }, { id: 'a4' }];
    const merged = mergeHydratedThreadMessages(current, view, new Set(['a1', 'a2']));
    // info a1/a2 已归档不复活，a3 为 JSONL 滞后追加
    expect(merged.messages).toEqual([{ id: 'card' }, { id: 'a4' }, { id: 'a3' }]);
    expect(merged.snapshotOnlyCount).toBe(3);
    expect(merged.archivedCount).toBe(2);
    expect(merged.appendedCount).toBe(1);
    expect(merged.changed).toBe(true);
  });

  it('超集成立：视图含全部快照 id，吸收为纯采纳（无分歧计数）', () => {
    const current = [{ id: 'm1' }, { id: 'm2' }];
    const view = [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }];
    const merged = mergeHydratedThreadMessages(current, view, new Set());
    expect(merged.messages).toEqual(view);
    expect(merged.snapshotOnlyCount).toBe(0);
    expect(merged.changed).toBe(true);
  });

  it('视图与快照完全一致：不判变更（跳过无意义覆盖）', () => {
    const current = [{ id: 'm1' }, { id: 'm2' }];
    const view = [{ id: 'm1' }, { id: 'm2' }];
    const merged = mergeHydratedThreadMessages(current, view, new Set());
    expect(merged.changed).toBe(false);
  });

  it('空视图（JSONL 无当前分支内容）：保留快照原样不判变更', () => {
    const current = [{ id: 'm1' }, { id: 'm2' }];
    const merged = mergeHydratedThreadMessages(current, [], new Set());
    expect(merged.messages).toEqual([{ id: 'm1' }, { id: 'm2' }]);
    expect(merged.snapshotOnlyCount).toBe(0);
    expect(merged.changed).toBe(false);
  });

  it('current 为 undefined（新线程）：采纳视图序列', () => {
    const view = [{ id: 'm1' }];
    const merged = mergeHydratedThreadMessages(undefined, view, new Set());
    expect(merged.messages).toEqual(view);
    expect(merged.changed).toBe(true);
  });

  it('压缩中断回滚：快照独有压缩卡被丢弃（rolledBackCount 计数，不追加）', () => {
    // info 显式统一元素类型：防止泛型 T 收窄到 { id } 后回调参数丢失 meta
    type CompactionCardMsg = { id: string; meta?: { compaction?: { level: string } } };
    const current: CompactionCardMsg[] = [
      { id: 'card1', meta: { compaction: { level: 'summary' } } },
      { id: 'm4' },
    ];
    const view: CompactionCardMsg[] = [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }, { id: 'm4' }];
    const merged = mergeHydratedThreadMessages(current, view, new Set(), {
      isCompactionCard: (m) => m.meta?.compaction != null,
    });
    expect(merged.messages).toEqual(view);
    expect(merged.rolledBackCount).toBe(1);
    expect(merged.snapshotOnlyCount).toBe(0);
    expect(merged.appendedCount).toBe(0);
    expect(merged.changed).toBe(true);
  });

  it('压缩投影去重：视图自带投影卡，快照旧卡（不同 id）丢弃不重复', () => {
    const current = [
      { id: 'snapCard', meta: { compaction: { level: 'summary' } } },
      { id: 'm4' },
    ];
    const view = [
      { id: 'entryCard', meta: { compaction: { level: 'summary' } } },
      { id: 'm4' },
    ];
    const merged = mergeHydratedThreadMessages(current, view, new Set(['m1', 'm2']), {
      isCompactionCard: (m) => m.meta?.compaction != null,
    });
    // info 仅视图侧卡保留（id=entry id），快照侧旧投影卡去重丢弃
    expect(merged.messages).toEqual(view);
    expect(merged.rolledBackCount).toBe(1);
    expect(merged.changed).toBe(true);
  });

  it('未传谓词：独有消息维持追加语义（既有调用不受影响）', () => {
    const current = [{ id: 'm1' }, { id: 'mx' }];
    const view = [{ id: 'm1' }];
    const merged = mergeHydratedThreadMessages(current, view, new Set());
    expect(merged.messages).toEqual([{ id: 'm1' }, { id: 'mx' }]);
    expect(merged.appendedCount).toBe(1);
    expect(merged.rolledBackCount).toBe(0);
  });
});

/** 归档判据提取：仅消息承载条目（message/custom_message）参与 */
describe('sessionContextCore.collectArchivedMessageIds', () => {
  it('收集 message 与 custom_message 的 id，忽略压缩/分叉等标记条目', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'c1', parentId: 'm1', timestamp: 2, kind: 'compaction', summary: '摘要', firstKeptEntryId: 'm1', tokensBefore: 10 },
      { id: 'cm1', parentId: 'c1', timestamp: 3, kind: 'custom_message', role: 'user', content: 'b' },
      { id: 'br', parentId: 'cm1', timestamp: 4, kind: 'branch_summary', summary: '分叉' },
    ];
    const ids = collectArchivedMessageIds(entries);
    expect(ids.has('m1')).toBe(true);
    expect(ids.has('cm1')).toBe(true);
    expect(ids.has('c1')).toBe(false);
    expect(ids.has('br')).toBe(false);
  });

  it('空 entries 返回空集合', () => {
    expect(collectArchivedMessageIds([]).size).toBe(0);
  });
});
