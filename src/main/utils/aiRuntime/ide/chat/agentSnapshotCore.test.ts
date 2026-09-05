/**
 * agentSnapshotCore 单测 — 快照登记语义 + unified diff 生成/应用
 *
 * 纯逻辑无 fs 依赖，覆盖：
 * - 快照会话登记表（首写快照/重复写保护/keep/revert/apply 后状态转移）
 * - unified diff 生成（新增文件/修改/删除行）
 * - unified diff 解析与应用（含行号漂移容错、新建文件）
 */
import {
  createSnapshotSession,
  registerSnapshot,
  applySnapshot,
  keepSnapshot,
  buildUnifiedDiff,
  applyUnifiedDiff,
  buildPendingPatches,
} from './agentSnapshotCore';

describe('快照会话登记表', () => {
  it('首写登记：记录原内容与存在性', () => {
    const session = createSnapshotSession();
    const entries = registerSnapshot(session, 'a.ts', 'C:/ws/a.ts', 'old', true);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      relPath: 'a.ts',
      previousContent: 'old',
      previousExists: true,
    });
  });

  it('同文件重复登记只保留首份快照（回滚语义=回到本轮前）', () => {
    const session = createSnapshotSession();
    registerSnapshot(session, 'a.ts', 'C:/ws/a.ts', 'old', true);
    const entries = registerSnapshot(session, 'a.ts', 'C:/ws/a.ts', 'newer', true);
    expect(entries).toHaveLength(1);
    expect(entries[0].previousContent).toBe('old');
  });

  it('apply 后条目从 pending 移除（已审阅应用）', () => {
    const session = createSnapshotSession();
    registerSnapshot(session, 'a.ts', 'C:/ws/a.ts', 'old', true);
    const after = applySnapshot(session, 'a.ts');
    expect(after).toHaveLength(0);
  });

  it('keep 后条目从 pending 移除且清除快照（保留变更=不回滚）', () => {
    const session = createSnapshotSession();
    registerSnapshot(session, 'a.ts', 'C:/ws/a.ts', 'old', true);
    const after = keepSnapshot(session, 'a.ts');
    expect(after).toHaveLength(0);
  });
});

describe('buildUnifiedDiff', () => {
  it('新建文件生成全加 hunk', () => {
    const diff = buildUnifiedDiff('a.ts', null, 'line1\nline2');
    expect(diff).toContain('+++ b/a.ts');
    expect(diff).toContain('+line1');
    expect(diff).toContain('+line2');
    expect(diff).toContain('@@');
  });

  it('修改文件生成 -/+ 行对', () => {
    const diff = buildUnifiedDiff('a.ts', 'old1\nold2\nold3', 'old1\nnew2\nold3');
    expect(diff).toContain('-old2');
    expect(diff).toContain('+new2');
  });

  it('无变更返回空 diff', () => {
    const diff = buildUnifiedDiff('a.ts', 'x', 'x');
    expect(diff).toBe('');
  });
});

describe('applyUnifiedDiff', () => {
  it('应用修改 hunk（精确上下文匹配）', () => {
    const original = 'old1\nold2\nold3';
    const diff = buildUnifiedDiff('a.ts', original, 'old1\nnew2\nold3');
    const applied = applyUnifiedDiff(original, diff);
    expect(applied.ok).toBe(true);
    expect(applied.content).toBe('old1\nnew2\nold3');
  });

  it('应用新建文件 hunk（原文为空）', () => {
    const diff = buildUnifiedDiff('a.ts', null, 'l1\nl2');
    const applied = applyUnifiedDiff(null, diff);
    expect(applied.ok).toBe(true);
    expect(applied.content).toBe('l1\nl2');
  });

  it('上下文不匹配时返回失败（防错位应用）', () => {
    const diff = buildUnifiedDiff('a.ts', 'A\nB\nC', 'A\nX\nC');
    const applied = applyUnifiedDiff('完全不同\n的内容', diff);
    expect(applied.ok).toBe(false);
  });
});

describe('buildPendingPatches', () => {
  it('每条目产出 {id, relPath, chunk}（chunk 为 unified diff）', async () => {
    const session = createSnapshotSession();
    registerSnapshot(session, 'a.ts', 'C:/ws/a.ts', 'old', true);
    const patches = await buildPendingPatches(session.entries, async () => 'new');
    expect(patches).toHaveLength(1);
    expect(patches[0].relPath).toBe('a.ts');
    expect(patches[0].chunk).toContain('+new');
  });

  it('新文件条目产出全加 diff', async () => {
    const session = createSnapshotSession();
    registerSnapshot(session, 'new.ts', 'C:/ws/new.ts', null, false);
    const patches = await buildPendingPatches(session.entries, async () => 'hello');
    expect(patches[0].chunk).toContain('+hello');
  });
});
