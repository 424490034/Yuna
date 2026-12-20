import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  appendBranchEntry,
  appendBudgetTrimEntry,
  appendCompactionEntry,
  appendMessageEntry,
  appendCachedSessionEntries,
  appendRewindRemounts,
  buildRewindRemountMessage,
  cacheThreadSessionEntries,
  entryToStoreMessage,
  getCachedSessionEntries,
  loadSession,
  migrateSnapshotToJsonl,
  pruneCachedSessionEntries,
  readSessionEntries,
  removeMessageEntry,
  sessionFilePath,
  storedEntryFromMessage,
  syncSnapshotToJsonl,
  type SessionStoreMessage,
  type SessionThreadMeta,
  type StoredMessageEntry,
} from './sessionStoreCore';
import { buildSessionEntriesView, SESSION_FILE_VERSION } from './sessionJsonlCore';
import type { MessageContentBlock } from './sessionMessageBlocksCore';
import { deriveCurrentView } from './sessionContextCore';
import type { SessionEntry } from './sessionEntriesCore';

describe('sessionStoreCore', () => {
  let root = '';
  const meta: SessionThreadMeta = { workspaceKey: 'folder:demo', title: '会话', createdAt: 1000 };
  const messages: SessionStoreMessage[] = [
    { id: 'm1', role: 'user', content: '你好' },
    { id: 'm2', role: 'assistant', content: '世界', status: 'failed' },
  ];

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-session-store-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('sessionFilePath：<root>/<workspaceKey>/<threadId>.jsonl（路径段清洗）', () => {
    const file = sessionFilePath({ root, workspaceKey: 'folder:demo', threadId: 't1' });
    expect(file).toBe(path.join(root, 'folder-demo', 't1.jsonl'));
  });

  it('迁移：首次把 messages 线性补 parentId 链写入 JSONL', async () => {
    const r = await migrateSnapshotToJsonl({ root, meta, threadId: 't1', messages, now: () => 5000 });
    expect(r.migrated).toBe(true);
    const lines = fs.readFileSync(r.file, 'utf-8').trimEnd().split('\n');
    // info header 行 + 两条 entry 行
    expect(lines.length).toBe(3);
    const header = JSON.parse(lines[0]);
    expect(header.threadId).toBe('t1');
    const e1 = JSON.parse(lines[1]);
    const e2 = JSON.parse(lines[2]);
    expect(e1.kind).toBe('message');
    expect(e1.parentId).toBeNull();
    expect(e2.parentId).toBe('m1');
    expect(e2.status).toBe('failed');
  });

  it('迁移幂等：JSONL 已存在时不重写', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't1', messages });
    const again = await migrateSnapshotToJsonl({
      root,
      meta,
      threadId: 't1',
      messages: [...messages, { id: 'm3', role: 'user', content: 'x' }],
    });
    expect(again.migrated).toBe(false);
  });

  it('loadSession：JSONL 存在时读 JSONL（source=jsonl）', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't1', messages });
    const s = await loadSession({
      root,
      meta,
      threadId: 't1',
      snapshotMessages: [{ id: 'snap', role: 'user', content: '陈旧' }],
    });
    expect(s.source).toBe('jsonl');
    expect(s.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(s.messages[1].status).toBe('failed');
  });

  it('loadSession：JSONL 缺失回退快照（source=snapshot）', async () => {
    const s = await loadSession({ root, meta, threadId: 't9', snapshotMessages: messages });
    expect(s.source).toBe('snapshot');
    expect(s.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('appendCompactionEntry：追加 compaction entry 后派生视图折叠', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't2', messages });
    const r = await appendCompactionEntry({
      root,
      meta,
      threadId: 't2',
      summary: '摘要',
      firstKeptEntryId: 'm2',
      tokensBefore: 100,
      now: () => 9000,
    });
    expect(r.ok).toBe(true);
    const entries = await readSessionEntries(sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't2' }));
    expect(entries.map((e) => e.kind)).toEqual(['message', 'message', 'compaction']);
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['摘要', '世界']);
  });

  it('appendCompactionEntry：压缩线路/签名/用量/工具修订号落盘可回放', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't2b', messages });
    await appendCompactionEntry({
      root,
      meta,
      threadId: 't2b',
      summary: '原生摘要',
      firstKeptEntryId: 'm2',
      tokensBefore: 120,
      tokensAfter: 40,
      method: 'summary',
      line: 'native',
      signature: 'sig-1',
      toolsRevision: 'tools-rev-1',
      usage: { inputTokens: 120, outputTokens: 40 },
      now: () => 9100,
    });
    const entries = await readSessionEntries(
      sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't2b' }),
    );
    const compaction = entries[entries.length - 1];
    expect(compaction).toMatchObject({
      kind: 'compaction',
      line: 'native',
      signature: 'sig-1',
      toolsRevision: 'tools-rev-1',
      usage: { inputTokens: 120, outputTokens: 40 },
    });
  });

  it('appendBudgetTrimEntry：裁剪记录覆盖正文且原文条目保留', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't2c', messages });
    await appendBudgetTrimEntry({
      root,
      meta,
      threadId: 't2c',
      changes: [{ entryId: 'm1', content: '[已裁剪]' }],
      now: () => 9200,
    });
    const entries = await readSessionEntries(
      sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't2c' }),
    );
    expect(entries.some((entry) => entry.kind === 'budget_trim')).toBe(true);
    expect(entries[0]).toMatchObject({ kind: 'message', content: '你好' });
    const view = deriveCurrentView(entries);
    expect(view.messages.map((message) => message.content)).toEqual(['[已裁剪]', '世界']);
  });

  it('appendBranchEntry：分叉后派生视图不含被弃消息', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't3', messages });
    const br = await appendBranchEntry({ root, meta, threadId: 't3', fromEntryId: 'm1', summary: '分叉摘要' });
    await appendMessageEntry({ root, meta, threadId: 't3', parentId: br.id, message: { id: 'm4', role: 'user', content: '重发' } });
    const entries = await readSessionEntries(sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't3' }));
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['你好', '分叉摘要', '重发']);
  });

  it('syncSnapshotToJsonl：只追加缺失消息（幂等）', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't4', messages: [messages[0]] });
    const r1 = await syncSnapshotToJsonl({ root, meta, threadId: 't4', messages });
    expect(r1.appended).toBe(1);
    const r2 = await syncSnapshotToJsonl({ root, meta, threadId: 't4', messages });
    expect(r2.appended).toBe(0);
    const entries = await readSessionEntries(sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't4' }));
    expect(entries.map((e) => e.id)).toEqual(['m1', 'm2']);
    expect(entries[1].parentId).toBe('m1');
  });

  it('syncSnapshotToJsonl：压缩提示卡（meta.compaction）不落盘为普通消息 entry', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't5', messages: [messages[0]] });
    const card: SessionStoreMessage = {
      id: 'card-1',
      role: 'user',
      content: '摘要',
      meta: { compaction: { level: 'summary', compressedCount: 1, keptCount: 1, at: 1000 } },
    };
    const r = await syncSnapshotToJsonl({ root, meta, threadId: 't5', messages: [...messages, card] });
    expect(r.appended).toBe(1);
    const entries = await readSessionEntries(sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't5' }));
    expect(entries.map((e) => e.id)).toEqual(['m1', 'm2']);
  });

  it('appendCompactionEntry：末条为历史压缩卡时 parentId 越过卡片挂到真实消息', async () => {
    // info 模拟迁移把压缩卡落成 entry（JSONL 末条为卡片）
    await migrateSnapshotToJsonl({
      root,
      meta,
      threadId: 't7',
      messages: [
        messages[0],
        { id: 'card-old', role: 'user', content: '旧摘要', meta: { compaction: { level: 'summary', compressedCount: 1, keptCount: 1, at: 1 } } },
      ],
    });
    const r = await appendCompactionEntry({
      root,
      meta,
      threadId: 't7',
      summary: '新摘要',
      firstKeptEntryId: 'm1',
      tokensBefore: 50,
    });
    expect(r.parentId).toBe('m1');
  });

  it('budget 裁剪：原位改写正文不覆盖 JSONL 原文，裁剪卡不落盘', async () => {
    const prev: SessionStoreMessage[] = [
      { id: 'm1', role: 'user', content: '问题：请分析下面这段日志' },
      { id: 'm2', role: 'assistant', content: '原始工具结果正文：很长的完整输出' },
      { id: 'm3', role: 'user', content: '继续' },
    ];
    await migrateSnapshotToJsonl({ root, meta, threadId: 't8', messages: prev });
    // info budget 裁剪：原位把工具结果正文换成占位（消息 id 不变），并插入裁剪提示卡
    const card: SessionStoreMessage = {
      id: 'budget-card-1',
      role: 'user',
      content: '已裁剪工具结果',
      meta: { compaction: { level: 'budget', compressedCount: 1, keptCount: 3, at: 1000 } },
    };
    const trimmed: SessionStoreMessage[] = [
      prev[0],
      { ...prev[1], content: '（工具结果已按预算裁剪）' },
      prev[2],
    ];
    await syncSnapshotToJsonl({ root, meta, threadId: 't8', messages: [card, ...trimmed] });

    const entries = await readSessionEntries(sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't8' }));
    // info 原文不可逆丢失防护：按 id 去重，裁剪后的正文不会回写覆盖原文
    expect(entries.map((e) => e.kind)).toEqual(['message', 'message', 'message']);
    const trimmedRow = entries.find((e) => e.id === 'm2');
    expect((trimmedRow as { content?: string }).content).toBe('原始工具结果正文：很长的完整输出');
    // info 裁剪卡是派生投影，不落盘（否则重启后超集判定会把裁剪态冲掉）
    expect(entries.some((e) => e.id === 'budget-card-1')).toBe(false);
  });

  it('appendCompactionEntry：持久化 tokensAfter/warning/method 供磁盘重建', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't9', messages });
    const r = await appendCompactionEntry({
      root,
      meta,
      threadId: 't9',
      summary: '摘要',
      firstKeptEntryId: 'm2',
      tokensBefore: 100,
      tokensAfter: 40,
      warning: '压缩后仍贴近阈值',
      method: 'summary',
    });
    expect(r.ok).toBe(true);
    const entries = await readSessionEntries(sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't9' }));
    const compaction = entries.find((e) => e.kind === 'compaction');
    expect(compaction).toMatchObject({
      summary: '摘要',
      tokensBefore: 100,
      tokensAfter: 40,
      warning: '压缩后仍贴近阈值',
      method: 'summary',
    });
  });

  it('appendCompactionEntry：新字段可缺省（向后兼容旧调用）', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't10', messages });
    const r = await appendCompactionEntry({
      root,
      meta,
      threadId: 't10',
      summary: '摘要',
      firstKeptEntryId: 'm2',
      tokensBefore: 100,
    });
    expect(r.ok).toBe(true);
    const entries = await readSessionEntries(sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't10' }));
    const compaction = entries.find((e) => e.kind === 'compaction');
    expect(compaction?.tokensAfter).toBeUndefined();
    expect(compaction?.warning).toBeUndefined();
  });

  it('压缩提交序列：原文全保留 + 派生视图无重复摘要卡', async () => {
    const prev: SessionStoreMessage[] = [
      { id: 'm1', role: 'user', content: 'a' },
      { id: 'm2', role: 'assistant', content: 'b' },
      { id: 'm3', role: 'user', content: 'c' },
    ];
    await migrateSnapshotToJsonl({ root, meta, threadId: 't6', messages: prev });
    // info 压缩卡（改写后首条，新 id）
    const card: SessionStoreMessage = {
      id: 'card-1',
      role: 'user',
      content: '摘要',
      meta: { compaction: { level: 'summary', compressedCount: 1, keptCount: 2, at: 1000 } },
    };
    // info 落盘顺序：镜像改写后视图 → 镜像压缩前原文 → 追加 compaction entry
    await syncSnapshotToJsonl({ root, meta, threadId: 't6', messages: [card, prev[1], prev[2]] });
    await syncSnapshotToJsonl({ root, meta, threadId: 't6', messages: prev });
    await appendCompactionEntry({
      root,
      meta,
      threadId: 't6',
      summary: '摘要',
      firstKeptEntryId: 'm2',
      tokensBefore: 100,
    });
    const entries = await readSessionEntries(sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't6' }));
    // info 原文 entry 永不删除
    expect(entries.map((e) => e.kind)).toEqual(['message', 'message', 'message', 'compaction']);
    expect(entries.map((e) => e.id)).toEqual(['m1', 'm2', 'm3', entries[3].id]);
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['摘要', 'b', 'c']);
  });

  it('buildRewindRemountMessage：工具结果 entry 生成新 id 副本，非工具 entry 拒绝', () => {
    const toolEntry: SessionEntry = {
      id: 't1',
      parentId: 'a1',
      timestamp: 3,
      kind: 'message',
      role: 'tool',
      content: JSON.stringify({ toolCallId: 'call-1' }),
    };
    const copy = buildRewindRemountMessage(toolEntry);
    expect(copy).toMatchObject({ id: 'rea-t1', role: 'tool', content: toolEntry.content });
    expect(copy?.id).not.toBe(toolEntry.id);
    const assistantEntry: SessionEntry = {
      id: 'a1',
      parentId: 'u1',
      timestamp: 2,
      kind: 'message',
      role: 'assistant',
      content: '执行',
    };
    expect(buildRewindRemountMessage(assistantEntry)).toBeNull();
    expect(buildRewindRemountMessage({
      id: 'br1',
      parentId: 'a1',
      timestamp: 4,
      kind: 'branch_summary',
      summary: '分叉',
    })).toBeNull();
  });

  it('appendRewindRemounts：sibling 工具结果按链追加到分支后并进入派生视图', async () => {
    const prev: SessionStoreMessage[] = [
      { id: 'm1', role: 'user', content: '查一下' },
      { id: 'm2', role: 'assistant', content: '执行' },
      { id: 'm3', role: 'tool', content: JSON.stringify({ toolCallId: 'call-1' }) },
    ];
    await migrateSnapshotToJsonl({ root, meta, threadId: 't11', messages: prev });
    const br = await appendBranchEntry({ root, meta, threadId: 't11', fromEntryId: 'm2', summary: '回退' });
    const toolEntries = (await readSessionEntries(
      sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't11' }),
    )).filter((entry) => entry.kind === 'message' && entry.role === 'tool');
    const r = await appendRewindRemounts({
      root,
      meta,
      threadId: 't11',
      parentId: br.id,
      entries: toolEntries,
    });
    expect(r.appended).toBe(1);
    expect(r.lastParentId).not.toBeNull();
    const entries = await readSessionEntries(
      sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't11' }),
    );
    // info 重挂副本挂在 branch entry 之后（新 id 防与原 entry 冲突）
    const remount = entries[entries.length - 1];
    expect(remount).toMatchObject({ kind: 'message', role: 'tool', parentId: br.id });
    expect(remount.id).toBe('rea-m3');
    const view = deriveCurrentView(entries);
    expect(view.messages.map((m) => m.content)).toEqual(['查一下', '执行', '回退', prev[2].content]);
    // info 幂等保护：同 id 副本已存在时跳过，不产生重复 entry
    const again = await appendRewindRemounts({
      root,
      meta,
      threadId: 't11',
      parentId: br.id,
      entries: toolEntries,
    });
    expect(again.appended).toBe(0);
    expect(again.lastParentId).toBeNull();
  });

  it('appendRewindRemounts：空清单直接返回零追加', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't12', messages });
    const r = await appendRewindRemounts({ root, meta, threadId: 't12', parentId: null, entries: [] });
    expect(r.appended).toBe(0);
    expect(r.lastParentId).toBeNull();
  });

  it('storedEntryFromMessage：消息含 blocks 时随 entry 落库', () => {
    const blocks: MessageContentBlock[] = [{ type: 'image-ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' }];
    const entry = storedEntryFromMessage({
      message: { id: 'm1', role: 'user', content: '看图', parts: [{ kind: 'image_ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' }], blocks },
      fallbackId: 'm1',
      parentId: null,
      timestamp: 1000,
    });
    expect(entry.blocks).toEqual(blocks);
    expect(entry.parts).toEqual([{ kind: 'image_ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' }]);
  });

  it('storedEntryFromMessage：消息无 blocks 且带附件引用 parts 时派生引用块', () => {
    const entry = storedEntryFromMessage({
      message: {
        id: 'm1',
        role: 'user',
        content: '看图',
        parts: [
          { kind: 'image_ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' },
          { kind: 'file_ref', relPath: 'docs/b.md' },
          { type: 'text', text: '非附件分片忽略' },
        ],
      },
      fallbackId: 'm1',
      parentId: 'p1',
      timestamp: 1000,
    });
    expect(entry.blocks).toEqual([
      { type: 'image-ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' },
      { type: 'file-ref', relPath: 'docs/b.md' },
    ]);
  });

  it('storedEntryFromMessage：纯文本消息不派生 blocks（避免与 content 双写）', () => {
    const entry = storedEntryFromMessage({
      message: { id: 'm1', role: 'user', content: '你好' },
      fallbackId: 'm1',
      parentId: null,
      timestamp: 1000,
    });
    expect(entry.blocks).toBeUndefined();
    expect('blocks' in entry).toBe(false);
  });

  it('appendMessageEntry：blocks 落盘 JSONL 并经 loadSession 回读', async () => {
    const blocks: MessageContentBlock[] = [{ type: 'image-ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' }];
    await migrateSnapshotToJsonl({ root, meta, threadId: 't13', messages });
    await appendMessageEntry({
      root,
      meta,
      threadId: 't13',
      parentId: 'm2',
      message: { id: 'm3', role: 'user', content: '看图', parts: [{ kind: 'image_ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' }], blocks },
    });
    const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't13' });
    const entries = await readSessionEntries(file);
    const target = entries.find((e) => e.id === 'm3');
    expect(target && target.kind === 'message' ? target.blocks : undefined).toEqual(blocks);
    const loaded = await loadSession({ root, meta, threadId: 't13' });
    expect(loaded.messages[2].blocks).toEqual(blocks);
  });

  it('旧记录无 blocks 字段照常读取（向后兼容）', async () => {
    await migrateSnapshotToJsonl({ root, meta, threadId: 't14', messages });
    const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't14' });
    const entries = await readSessionEntries(file);
    expect(entries[0].kind === 'message' && entries[0].blocks).toBeUndefined();
    const loaded = await loadSession({ root, meta, threadId: 't14' });
    expect(loaded.messages[0].blocks).toBeUndefined();
  });

  it('entryToStoreMessage：raw 早于 blocks 字段时由 entry 层补全（round-trip 不丢块）', () => {
    const blocks: MessageContentBlock[] = [{ type: 'image-ref', relPath: '.yuna/attachments/a.png' }];
    const message = entryToStoreMessage({
      id: 'm1',
      parentId: null,
      timestamp: 1,
      kind: 'message',
      role: 'user',
      content: '看图',
      blocks,
      raw: { id: 'm1', role: 'user', content: '看图' },
    } as StoredMessageEntry);
    expect(message.blocks).toEqual(blocks);
    expect(message.content).toBe('看图');
  });

  it('entryToStoreMessage：raw 与 entry 均带 blocks 时以 raw 为准（无损原文优先）', () => {
    const entryBlocks: MessageContentBlock[] = [{ type: 'image-ref', relPath: '.yuna/attachments/a.png' }];
    const rawBlocks: MessageContentBlock[] = [{ type: 'image-ref', relPath: '.yuna/attachments/b.png' }];
    const message = entryToStoreMessage({
      id: 'm1',
      parentId: null,
      timestamp: 1,
      kind: 'message',
      role: 'user',
      content: '看图',
      blocks: entryBlocks,
      raw: { id: 'm1', role: 'user', content: '看图', blocks: rawBlocks },
    } as StoredMessageEntry);
    expect(message.blocks).toEqual(rawBlocks);
  });

  it('syncSnapshotToJsonl：blocks 消息幂等镜像不双写且块保留', async () => {
    const blocks: MessageContentBlock[] = [{ type: 'image-ref', relPath: '.yuna/attachments/a.png' }];
    const withBlocks: SessionStoreMessage[] = [
      ...messages,
      { id: 'm3', role: 'user', content: '看图', parts: [{ kind: 'image_ref', relPath: '.yuna/attachments/a.png' }], blocks },
    ];
    await migrateSnapshotToJsonl({ root, meta, threadId: 't15', messages: [messages[0]] });
    await syncSnapshotToJsonl({ root, meta, threadId: 't15', messages: withBlocks });
    const second = await syncSnapshotToJsonl({ root, meta, threadId: 't15', messages: withBlocks });
    expect(second.appended).toBe(0);
    const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't15' });
    const lines = fs.readFileSync(file, 'utf-8').trimEnd().split('\n');
    expect(lines.length).toBe(4);
    const entries = await readSessionEntries(file);
    const target = entries.find((e) => e.id === 'm3');
    expect(target && target.kind === 'message' ? target.blocks : undefined).toEqual(blocks);
  });

  it('buildRewindRemountMessage：重挂副本携带 blocks', () => {
    const blocks: MessageContentBlock[] = [{ type: 'image-ref', relPath: '.yuna/attachments/a.png' }];
    const copy = buildRewindRemountMessage({
      id: 't1',
      parentId: 'a1',
      timestamp: 3,
      kind: 'message',
      role: 'tool',
      content: '结果',
      blocks,
    });
    expect(copy).toMatchObject({ id: 'rea-t1', role: 'tool', content: '结果' });
    expect(copy?.blocks).toEqual(blocks);
  });

  describe('会话版本迁移收口（装载链路接线）', () => {
    // info 写入旧版会话文件（header 缺 v + 旧格式 entry 行）
    function writeLegacyFile(target: string, entryLines: string[]): void {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const header = JSON.stringify({ threadId: 't20', workspaceKey: meta.workspaceKey, createdAt: 1000, title: '会话' });
      fs.writeFileSync(target, [header, ...entryLines].map((line) => `${line}\n`).join(''), 'utf-8');
    }

    it('loadSession：旧版（缺 v）会话装载执行迁移并回写当前版本 header', async () => {
      const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't20' });
      writeLegacyFile(file, [
        JSON.stringify({ id: 'm1', parentId: null, type: 'message', role: 'user', content: '你好', timestamp: '2026-01-01T00:00:00.000Z' }),
      ]);
      const loaded = await loadSession({ root, meta, threadId: 't20' });
      expect(loaded.source).toBe('jsonl');
      expect(loaded.entries[0]).toMatchObject({
        id: 'm1',
        kind: 'message',
        timestamp: Date.parse('2026-01-01T00:00:00.000Z'),
      });
      // info 回写后 header 带当前版本，entry 已规范落盘
      const lines = fs.readFileSync(file, 'utf-8').trimEnd().split('\n');
      expect(JSON.parse(lines[0]).v).toBe(SESSION_FILE_VERSION);
      expect(JSON.parse(lines[1]).kind).toBe('message');
    });

    it('loadSession：当前版本（v1）会话不回写（文件字节不变）', async () => {
      await migrateSnapshotToJsonl({ root, meta, threadId: 't21', messages });
      const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't21' });
      const before = fs.readFileSync(file, 'utf-8');
      await loadSession({ root, meta, threadId: 't21' });
      expect(fs.readFileSync(file, 'utf-8')).toBe(before);
    });

    it('loadSession：载荷非法 entry 丢弃不崩溃，合法条目照常返回', async () => {
      await migrateSnapshotToJsonl({ root, meta, threadId: 't22', messages });
      const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't22' });
      // info 追加缺 content 的 message entry（载荷非法）
      fs.appendFileSync(file, `${JSON.stringify({ id: 'bad', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user' })}\n`);
      const loaded = await loadSession({ root, meta, threadId: 't22' });
      expect(loaded.entries.map((e) => e.id)).toEqual(['m1', 'm2']);
      expect(loaded.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
    });

    it('loadSession：无 header 旧文件内存迁移且不回写（首行 entry 不被覆盖）', async () => {
      const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't23' });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const legacyLines = [
        JSON.stringify({ id: 'm1', parentId: null, type: 'message', role: 'user', content: '你好', timestamp: '2026-01-01T00:00:00.000Z' }),
        JSON.stringify({ id: 'm2', parentId: 'm1', type: 'message', role: 'assistant', content: '世界', timestamp: '2026-01-01T00:00:01.000Z' }),
      ];
      const raw = legacyLines.map((line) => `${line}\n`).join('');
      fs.writeFileSync(file, raw, 'utf-8');
      const loaded = await loadSession({ root, meta, threadId: 't23' });
      // info 首行按既有语义被消费为退化 header，第二行迁移为规范 entry
      expect(loaded.entries).toHaveLength(1);
      expect(loaded.entries[0]).toMatchObject({ id: 'm2', kind: 'message' });
      // info 无 header 文件禁止回写（避免合成 header 覆盖首行 entry）
      expect(fs.readFileSync(file, 'utf-8')).toBe(raw);
    });
  });
  it('thinking 字段随消息落库并在重载后还原，缺省消息不补字段', async () => {
    const withThinking: SessionStoreMessage[] = [
      { id: 'm1', role: 'user', content: '问题' },
      { id: 'm2', role: 'assistant', content: '答', thinking: '先分析\n再执行' },
      { id: 'm3', role: 'assistant', content: '无思考' },
    ];
    const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId: 't11' });
    await migrateSnapshotToJsonl({ root, meta, threadId: 't11', messages: withThinking });

    // info 落盘 entry 带 thinking（raw 与附加字段均可还原）
    const lines = fs.readFileSync(file, 'utf-8').trimEnd().split('\n');
    expect(lines[2]).toContain('"thinking":"先分析\\n再执行"');

    const loaded = await loadSession({ root, meta, threadId: 't11' });
    expect(loaded.source).toBe('jsonl');
    expect(loaded.messages[1]?.thinking).toBe('先分析\n再执行');
    // info 无思考的消息不补字段，重载后保持缺省
    expect(loaded.messages[2]?.thinking).toBeUndefined();
  });

  it('removeMessageEntry：移除中间 Brief 消息并把子条目重挂到父节点，重载不复活', async () => {
    const withBrief: SessionStoreMessage[] = [
      { id: 'm1', role: 'user', content: '问题' },
      {
        id: 'brief-1',
        role: 'user',
        content: '',
        meta: {
          voiceBrief: {
            sessionId: 'disc-1',
            markdown: '## Brief',
            rootQuestion: '根问题',
            changeCount: 0,
            injected: false,
            checkpointPath: '.yuna/discussions/disc-1',
          },
        },
      },
      { id: 'm3', role: 'assistant', content: '回答' },
    ];
    const threadId = 't-remove-brief';
    await migrateSnapshotToJsonl({ root, meta, threadId, messages: withBrief });

    const result = await removeMessageEntry({ root, meta, threadId, messageId: 'brief-1' });
    expect(result).toEqual({ ok: true, removed: true });

    // info JSONL 中去掉 Brief，且后继消息 parentId 重挂到 m1 保持链连续
    const entries = await readSessionEntries(sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId }));
    expect(entries.map((entry) => entry.id)).toEqual(['m1', 'm3']);
    const tail = entries.find((entry) => entry.id === 'm3');
    expect(tail?.parentId).toBe('m1');

    // info 重新装载不复活被移除的 Brief 消息
    const loaded = await loadSession({ root, meta, threadId });
    expect(loaded.messages.map((message) => message.id)).toEqual(['m1', 'm3']);

    // info 再次移除已不存在的条目幂等返回 removed=false
    const again = await removeMessageEntry({ root, meta, threadId, messageId: 'brief-1' });
    expect(again).toEqual({ ok: true, removed: false });
  });

  describe('session entries 分块缓存', () => {
    /** 构造可缓存的消息 entry */
    function cacheEntry(index: number): SessionEntry {
      return {
        id: `cache-${index}`,
        parentId: index > 0 ? `cache-${index - 1}` : null,
        timestamp: index + 1,
        kind: 'message',
        role: 'user',
        content: String(index),
      };
    }

    it('跨 64 项分块增量追加保持完整顺序', () => {
      const threadId = 'cache-chunked-order';
      const all = Array.from({ length: 130 }, (_, index) => cacheEntry(index));
      const base = all.slice(0, 65);
      cacheThreadSessionEntries(threadId, base);
      appendCachedSessionEntries(threadId, buildSessionEntriesView(base), all.slice(65));
      expect(getCachedSessionEntries(threadId)?.map((entry) => entry.id)).toEqual(
        all.map((entry) => entry.id),
      );
      expect(pruneCachedSessionEntries(threadId)).toBe(true);
    });

    it('基线失配时按最新基线重建缓存', () => {
      const threadId = 'cache-rebuild';
      cacheThreadSessionEntries(threadId, [cacheEntry(1), cacheEntry(2)]);
      appendCachedSessionEntries(
        threadId,
        buildSessionEntriesView([cacheEntry(1)]),
        [cacheEntry(3)],
      );
      expect(getCachedSessionEntries(threadId)?.map((entry) => entry.id)).toEqual([
        'cache-1',
        'cache-3',
      ]);
      pruneCachedSessionEntries(threadId);
    });
  });
});
