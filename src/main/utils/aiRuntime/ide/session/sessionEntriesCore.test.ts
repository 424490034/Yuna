import {
  buildBranch,
  entriesToMessages,
  inferLeaf,
  isSessionEntry,
  migrateLegacySessionEntry,
  type SessionEntry,
} from './sessionEntriesCore';
import {
  blocksFromText,
  hasNonTextBlocks,
  parseMessageBlocks,
  textOfBlocks,
} from './sessionMessageBlocksCore';

/** 构造线性 entry 链 e1 <- e2 <- e3 */
function linearChain(): SessionEntry[] {
  return [
    { id: 'e1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
    { id: 'e2', parentId: 'e1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
    { id: 'e3', parentId: 'e2', timestamp: 3, kind: 'message', role: 'user', content: 'c' },
  ];
}

describe('sessionEntriesCore', () => {
  it('inferLeaf：末条 entry 为 leaf', () => {
    expect(inferLeaf(linearChain())).toBe('e3');
  });

  it('inferLeaf：model_usage.activeLeafId 覆盖末条推断', () => {
    const entries: SessionEntry[] = [
      ...linearChain(),
      { id: 'u1', parentId: 'e3', timestamp: 4, kind: 'model_usage', activeLeafId: 'e2' },
    ];
    expect(inferLeaf(entries)).toBe('e2');
  });

  it('buildBranch：从 leaf 回溯到 fromId（按时间正序）', () => {
    const entries = linearChain();
    expect(buildBranch(entries, 'e1').map((e) => e.id)).toEqual(['e1', 'e2', 'e3']);
    expect(buildBranch(entries, 'e2').map((e) => e.id)).toEqual(['e2', 'e3']);
  });

  it('buildBranch：直接消费可重复迭代器，不要求先展开数组', () => {
    const entries = linearChain();
    const iterable: Iterable<SessionEntry> = {
      *[Symbol.iterator]() {
        yield* entries;
      },
    };
    expect(buildBranch(iterable, 'e1').map((entry) => entry.id)).toEqual(['e1', 'e2', 'e3']);
    expect(inferLeaf(iterable)).toBe('e3');
  });

  it('分叉：branch_summary 后从分叉点取新分支', () => {
    const entries: SessionEntry[] = [
      ...linearChain(),
      { id: 'e4', parentId: 'e1', timestamp: 5, kind: 'message', role: 'assistant', content: 'alt' },
    ];
    // info leaf = e4，回溯到 e1
    expect(buildBranch(entries, 'e1').map((e) => e.id)).toEqual(['e1', 'e4']);
  });

  it('entriesToMessages：仅取 message 且按 branch 顺序', () => {
    const entries: SessionEntry[] = [
      ...linearChain(),
      { id: 'c1', parentId: 'e3', timestamp: 6, kind: 'compaction', summary: 's', firstKeptEntryId: 'e2', tokensBefore: 10 },
    ];
    const messages = entriesToMessages(entries);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(messages[2].content).toBe('c');
  });
});

describe('migrateLegacySessionEntry', () => {
  it('type 别名与 ISO 时间戳迁移为规范 entry', () => {
    const entry = migrateLegacySessionEntry({
      id: 'e1',
      type: 'message',
      role: 'user',
      content: 'a',
      timestamp: '2026-01-01T00:00:00.000Z',
    });
    expect(entry).toMatchObject({ kind: 'message', timestamp: Date.parse('2026-01-01T00:00:00.000Z') });
  });

  it('非法条目返回 null', () => {
    expect(migrateLegacySessionEntry({ id: 'x' })).toBeNull();
    expect(migrateLegacySessionEntry(null)).toBeNull();
  });
});

describe('isSessionEntry 载荷校验', () => {
  // info 构造带基础字段的条目（id/timestamp/kind 齐全）
  function base(kind: string, extra: Record<string, unknown>): Record<string, unknown> {
    return { id: 'e1', parentId: null, timestamp: 1, kind, ...extra };
  }

  it('message：缺 role 或 content 判非法，空串合法', () => {
    expect(isSessionEntry(base('message', { role: 'user' }))).toBe(false);
    expect(isSessionEntry(base('message', { content: 'a' }))).toBe(false);
    expect(isSessionEntry(base('message', { role: 'user', content: '' }))).toBe(true);
    expect(isSessionEntry(base('message', { role: 'user', content: 'a' }))).toBe(true);
  });

  it('compaction：缺 summary 或 firstKeptEntryId 判非法', () => {
    expect(isSessionEntry(base('compaction', { summary: 's' }))).toBe(false);
    expect(isSessionEntry(base('compaction', { firstKeptEntryId: 'e1' }))).toBe(false);
    expect(isSessionEntry(base('compaction', { summary: 's', firstKeptEntryId: 'e1', tokensBefore: 1 }))).toBe(true);
  });

  it('branch_summary：根分叉（parentId null）合法，缺 summary 或缺 parentId 键判非法', () => {
    // info 根分叉（parentId null）为生成端合法形状
    expect(isSessionEntry({ id: 'e1', parentId: null, timestamp: 1, kind: 'branch_summary', summary: 's' })).toBe(true);
    // info 缺 summary 判非法
    expect(isSessionEntry({ id: 'e1', parentId: 'p1', timestamp: 1, kind: 'branch_summary' })).toBe(false);
    // info 缺 parentId 键判非法（生成端恒写入该键）
    expect(isSessionEntry({ id: 'e1', timestamp: 1, kind: 'branch_summary', summary: 's' })).toBe(false);
  });

  it('reset_boundary：无额外载荷要求', () => {
    expect(isSessionEntry(base('reset_boundary', {}))).toBe(true);
  });

  it('未知 kind：仅基础字段校验（前向兼容）', () => {
    expect(isSessionEntry(base('future_kind', { payload: { x: 1 } }))).toBe(true);
  });

  it('基础字段缺失仍判非法', () => {
    expect(isSessionEntry({ id: 'e1', timestamp: 1 })).toBe(false);
  });
});

describe('sessionMessageBlocksCore', () => {
  it('parseMessageBlocks：七类块容错解析，非法块丢弃', () => {
    const blocks = parseMessageBlocks([
      { type: 'text', text: '正文' },
      { type: 'thinking', text: '思考', signature: 'sig-1' },
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } },
      { type: 'tool-result', toolCallId: 'call-1', toolName: 'read', output: 'ok' },
      { type: 'image', mediaType: 'image/png', data: 'aGVsbG8=' },
      { type: 'image-ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' },
      { type: 'file-ref', relPath: 'docs/b.md' },
      { type: 'unknown' },
      'bad',
    ]);
    expect(blocks).toEqual([
      { type: 'text', text: '正文' },
      { type: 'thinking', text: '思考', signature: 'sig-1' },
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } },
      { type: 'tool-result', toolCallId: 'call-1', toolName: 'read', output: 'ok' },
      { type: 'image', mediaType: 'image/png', data: 'aGVsbG8=' },
      { type: 'image-ref', relPath: '.yuna/attachments/a.png', sha256: 'sha-1' },
      { type: 'file-ref', relPath: 'docs/b.md' },
    ]);
  });

  it('parseMessageBlocks：非数组或全非法返回 null', () => {
    expect(parseMessageBlocks('bad')).toBeNull();
    expect(parseMessageBlocks([{ type: 'unknown' }])).toBeNull();
  });

  it('blocksFromText：文本投影为单个文本块', () => {
    expect(blocksFromText('你好')).toEqual([{ type: 'text', text: '你好' }]);
  });

  it('textOfBlocks：块序列投影为可读文本', () => {
    expect(textOfBlocks([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }])).toBe('a\nb');
    expect(
      textOfBlocks([{ type: 'image-ref', relPath: '.yuna/attachments/a.png' }]),
    ).toBe('[image-ref:.yuna/attachments/a.png]');
    expect(textOfBlocks([{ type: 'file-ref', relPath: 'docs/b.md' }])).toBe('[file-ref:docs/b.md]');
  });

  it('hasNonTextBlocks：含非文本块时为真', () => {
    expect(hasNonTextBlocks([{ type: 'text', text: 'a' }])).toBe(false);
    expect(hasNonTextBlocks([{ type: 'text', text: 'a' }, { type: 'thinking', text: 't' }])).toBe(true);
  });

  it('MessageEntry.blocks：携带 blocks 的 entry 通过形状守卫', () => {
    const entry: SessionEntry = {
      id: 'e1',
      parentId: null,
      timestamp: 1,
      kind: 'message',
      role: 'user',
      content: '看图',
      blocks: [{ type: 'image-ref', relPath: '.yuna/attachments/a.png' }],
    };
    expect(isSessionEntry(entry)).toBe(true);
    expect(entry.kind === 'message' && entry.blocks?.[0]?.type).toBe('image-ref');
  });
});
