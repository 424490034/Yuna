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
  buildInverseUnifiedDiff,
  isStalePatchError,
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

  it('CRLF 基线：LF 域 diff 正常应用且写回还原 CRLF', () => {
    const previous = 'line1\r\nline2\r\nline3';
    const diff = ['@@ -1,3 +1,3 @@', ' line1', '-line2', '+line2-changed', ' line3'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('line1\r\nline2-changed\r\nline3');
  });

  it('CRLF chunk 入口归一：CRLF diff 应用到 CRLF 基线结果正确', () => {
    const previous = 'alpha\r\nbeta\r\ngamma';
    const diff = ['@@ -1,3 +1,3 @@', ' alpha', '-beta', '+beta-2', ' gamma'].join('\r\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('alpha\r\nbeta-2\r\ngamma');
  });

  it('混合行尾基线：含任一 CRLF 即整文件按 CRLF 还原（近似处理）', () => {
    const previous = 'head\r\nmixed\nline3';
    const diff = ['@@ -1,3 +1,3 @@', ' head', '-mixed', '+mixed-2', ' line3'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('head\r\nmixed-2\r\nline3');
  });

  it('CRLF 基线尾部空段伪影：尾部空上下文行不参与校验', () => {
    const previous = 'only\r\nlines\r\n';
    const diff = '@@ -1,3 +1,3 @@\r\n only\r\n lines\r\n';
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('only\r\nlines\r\n');
  });

  it('尾随空白容忍：删除行文件侧带尾随空格仍应用成功', () => {
    const previous = 'head\ndelete me   \ntail';
    const diff = ['@@ -1,3 +1,3 @@', ' head', '-delete me', '+delete-me-2', ' tail'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('head\ndelete-me-2\ntail');
  });

  it('尾随空白容忍：上下文行文件侧带尾随空格仍应用成功且保留原始行', () => {
    const previous = 'head\nctx  \ntail';
    const diff = ['@@ -1,3 +1,3 @@', ' head', ' ctx', '-tail', '+tail-2'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('head\nctx  \ntail-2');
  });

  it('尾随空白容忍：chunk 上下文带尾随空格而文件侧干净仍匹配', () => {
    const previous = 'head\nctx\ntail';
    const diff = ['@@ -1,3 +1,3 @@', ' head', ' ctx ', '-tail', '+tail-2'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(true);
    expect(result.content).toBe('head\nctx\ntail-2');
  });

  it('前导空白差异仍拒绝（缩进语义不放松，防错位应用）', () => {
    const previous = 'head\n  ctx\ntail';
    const diff = ['@@ -1,3 +1,3 @@', ' head', ' ctx', '-tail', '+tail-2'].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(false);
  });

  it('hunk 重叠：返回 hunk-overlap 防错位应用', () => {
    const previous = 'a\nb\nc';
    const diff = [
      '@@ -3,1 +3,1 @@',
      '-c',
      '+c2',
      '@@ -1,1 +1,1 @@',
      '-a',
      '+a2',
    ].join('\n');
    const result = applyUnifiedDiff(previous, diff);
    expect(result.ok).toBe(false);
    expect(result.error).toBe('hunk-overlap');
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

  it('删除场景（文件已消失且原有内容）产出全删 diff，不再静默跳过', async () => {
    const session = createSnapshotSession();
    registerSnapshot(session, 'gone.ts', 'C:/ws/gone.ts', 'old1\nold2', true);
    const patches = await buildPendingPatches(session.entries, async () => null);
    expect(patches).toHaveLength(1);
    expect(patches[0].relPath).toBe('gone.ts');
    expect(patches[0].chunk).toContain('-old1');
    expect(patches[0].chunk).toContain('-old2');
  });

  it('新文件条目消失（无基线）不产出补丁', async () => {
    const session = createSnapshotSession();
    registerSnapshot(session, 'phantom.ts', 'C:/ws/phantom.ts', null, false);
    const patches = await buildPendingPatches(session.entries, async () => null);
    expect(patches).toHaveLength(0);
  });
});

describe('buildInverseUnifiedDiff', () => {
  it('交换 +/- 行并保留文件头与上下文', () => {
    const chunk = ['--- a/a.ts', '+++ b/a.ts', '@@ -1,3 +1,3 @@', ' ctx', '-old', '+new', ' ctx2'].join('\n');
    const inv = buildInverseUnifiedDiff(chunk);
    const lines = inv.split('\n');
    expect(lines[0]).toBe('--- a/a.ts');
    expect(lines[1]).toBe('+++ b/a.ts');
    expect(lines[3]).toBe(' ctx');
    expect(lines[4]).toBe('+old');
    expect(lines[5]).toBe('-new');
  });

  it('hunk 头 old/new 行号互换', () => {
    const chunk = ['--- a/a.ts', '+++ b/a.ts', '@@ -10,3 +12,4 @@', '-x', '+y'].join('\n');
    const inv = buildInverseUnifiedDiff(chunk);
    expect(inv.split('\n')[2]).toBe('@@ -12,4 +10,3 @@');
  });

  it('往返还原：应用补丁后应用逆补丁恢复原内容', () => {
    const original = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7'].join('\n');
    const modified = ['l1', 'l2', 'X3', 'X4', 'l5', 'added', 'l6', 'l7'].join('\n');
    const diff = buildUnifiedDiff('a.ts', original, modified);
    const applied = applyUnifiedDiff(original, diff);
    expect(applied.ok).toBe(true);
    const inv = buildInverseUnifiedDiff(diff);
    const restored = applyUnifiedDiff(applied.content ?? '', inv);
    expect(restored.ok).toBe(true);
    expect(restored.content).toBe(original);
  });
});

describe('isStalePatchError', () => {
  it('上下文/删除行不匹配、hunk 重叠、基线漂移、新文件内容冲突均判为过期', () => {
    expect(isStalePatchError('context-mismatch at line 3 (expected "a", got "b")')).toBe(true);
    expect(isStalePatchError('delete-mismatch at line 2 (expected "x", got "y")')).toBe(true);
    expect(isStalePatchError('hunk-overlap')).toBe(true);
    expect(isStalePatchError('file-modified-since-snapshot')).toBe(true);
    expect(isStalePatchError('file-exists-with-different-content')).toBe(true);
  });

  it('环境/IO 类错误不判为过期（仍应显式失败）', () => {
    expect(isStalePatchError('no-workspace-or-outside')).toBe(false);
    expect(isStalePatchError('apply-failed')).toBe(false);
    expect(isStalePatchError('EACCES: permission denied, open /ws/a.ts')).toBe(false);
    expect(isStalePatchError(undefined)).toBe(false);
    expect(isStalePatchError('')).toBe(false);
  });
});
