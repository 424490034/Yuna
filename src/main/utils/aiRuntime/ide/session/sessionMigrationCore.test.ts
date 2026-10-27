// info 会话版本迁移核心测试：版本门透传、v0 别名迁移、载荷校验丢弃与告警
import { createSessionEntryLoader, loadValidatedSessionEntries } from './sessionMigrationCore';

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { aiLogger } from '../../../logger';

// info 构造规范 message entry（当前版本形状）
function canonicalMessage(id: string): Record<string, unknown> {
  return { id, parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' };
}

// info 构造旧格式 message entry（type 别名 + ISO 时间戳）
function legacyMessage(id: string): Record<string, unknown> {
  return { id, parentId: null, type: 'message', role: 'user', content: 'a', timestamp: '2026-01-01T00:00:00.000Z' };
}

describe('sessionMigrationCore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('当前版本透传：v1 规范条目原样返回且不标记迁移', () => {
    const raw = canonicalMessage('e1');
    const r = loadValidatedSessionEntries({ headerVersion: 1, rawEntries: [raw] });
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({ id: 'e1', kind: 'message' });
    expect(r.migrated).toBe(false);
    expect(r.dropped).toBe(0);
    expect(aiLogger.warn).not.toHaveBeenCalled();
  });

  it('v0 旧版迁移：type 别名与 ISO 时间戳归一（迁移先于校验的顺序锁定）', () => {
    const r = loadValidatedSessionEntries({ headerVersion: 0, rawEntries: [legacyMessage('e1')] });
    expect(r.migrated).toBe(true);
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({
      id: 'e1',
      kind: 'message',
      timestamp: Date.parse('2026-01-01T00:00:00.000Z'),
    });
    expect(r.dropped).toBe(0);
  });

  it('缺版本 header 按旧版口径迁移（无 header 旧文件兼容）', () => {
    const r = loadValidatedSessionEntries({ headerVersion: 0, rawEntries: [legacyMessage('e1')] });
    expect(r.migrated).toBe(true);
    expect(r.entries[0]?.kind).toBe('message');
  });

  it('载荷校验：message 缺 content 丢弃并告警（含 entryId/kind），合法兄弟条目保留', () => {
    const broken = { id: 'bad', parentId: null, timestamp: 2, kind: 'message', role: 'user' };
    const r = loadValidatedSessionEntries({ headerVersion: 1, rawEntries: [canonicalMessage('e1'), broken] });
    expect(r.entries.map((e) => e.id)).toEqual(['e1']);
    expect(r.dropped).toBe(1);
    expect(aiLogger.warn).toHaveBeenCalledTimes(1);
    const warnText = String((aiLogger.warn as jest.Mock).mock.calls[0]?.[0]);
    expect(warnText).toContain('bad');
    expect(warnText).toContain('message');
  });

  it('载荷校验：compaction 缺 firstKeptEntryId 丢弃', () => {
    const broken = { id: 'c1', parentId: null, timestamp: 1, kind: 'compaction', summary: 's' };
    const r = loadValidatedSessionEntries({ headerVersion: 1, rawEntries: [broken] });
    expect(r.entries).toHaveLength(0);
    expect(r.dropped).toBe(1);
  });

  it('载荷校验：branch_summary 根分叉（parentId null）合法，缺 summary 或缺 parentId 键丢弃', () => {
    const rootFork = { id: 'br1', parentId: null, timestamp: 1, kind: 'branch_summary', summary: '分叉' };
    const noSummary = { id: 'br2', parentId: 'e1', timestamp: 2, kind: 'branch_summary' };
    const noParentKey = { id: 'br3', timestamp: 3, kind: 'branch_summary', summary: 's' };
    const r = loadValidatedSessionEntries({ headerVersion: 1, rawEntries: [rootFork, noSummary, noParentKey] });
    expect(r.entries.map((e) => e.id)).toEqual(['br1']);
    expect(r.dropped).toBe(2);
  });

  it('载荷校验：reset_boundary 最小 entry 保留', () => {
    const entry = { id: 'rb1', parentId: null, timestamp: 1, kind: 'reset_boundary' };
    const r = loadValidatedSessionEntries({ headerVersion: 1, rawEntries: [entry] });
    expect(r.entries).toHaveLength(1);
    expect(r.dropped).toBe(0);
  });

  it('载荷校验：未知 kind 仅基础校验（前向兼容保留）', () => {
    const entry = { id: 'f1', parentId: null, timestamp: 1, kind: 'future_kind', payload: { x: 1 } };
    const r = loadValidatedSessionEntries({ headerVersion: 1, rawEntries: [entry] });
    expect(r.entries).toHaveLength(1);
    expect(r.dropped).toBe(0);
  });

  it('前向版本透传：header 版本高于当前不迁移', () => {
    const raw = canonicalMessage('e1');
    const r = loadValidatedSessionEntries({ headerVersion: 2, rawEntries: [raw] });
    expect(r.migrated).toBe(false);
    expect(r.entries).toHaveLength(1);
  });

  it('createSessionEntryLoader：流式单条口径与批量一致（迁移 + 校验 + 告警）', () => {
    jest.clearAllMocks();
    const load = createSessionEntryLoader({ headerVersion: 0 });
    const migrated = load(legacyMessage('e1'));
    expect(migrated).toMatchObject({ id: 'e1', kind: 'message' });
    const invalid = load({ id: 'bad', parentId: null, timestamp: 2, kind: 'message', role: 'user' });
    expect(invalid).toBeNull();
    expect(aiLogger.warn).toHaveBeenCalledTimes(1);
  });
});
