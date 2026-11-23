/**
 * 远端写入预检测试：mtime/size 冲突、类型拒绝与临时路径。
 */
import {
  buildRemoteWriteTempPath,
  evaluateRemoteWritePrecheck,
  remoteWriteVersionKey,
} from '../remoteWriteGuardCore';

/** 读时基准版本 */
const BASE = { mtimeMs: 1000, size: 10 };

describe('远端写入预检', () => {
  it('无读时基准：新建或覆盖放行', () => {
    expect(evaluateRemoteWritePrecheck({ targetPath: '/a', exists: false })).toEqual({ ok: true });
    expect(
      evaluateRemoteWritePrecheck({
        targetPath: '/a',
        exists: true,
        current: { ...BASE },
        currentType: '-',
      }),
    ).toEqual({ ok: true });
  });

  it('版本一致放行', () => {
    expect(
      evaluateRemoteWritePrecheck({
        targetPath: '/a',
        baseline: { ...BASE },
        exists: true,
        current: { ...BASE },
        currentType: '-',
      }),
    ).toEqual({ ok: true });
  });

  it('大小变化 → CONFLICT 且要求重读', () => {
    const result = evaluateRemoteWritePrecheck({
      targetPath: '/a',
      baseline: { ...BASE },
      exists: true,
      current: { mtimeMs: 1000, size: 99 },
      currentType: '-',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('modified');
      expect(result.message).toContain('CONFLICT');
      expect(result.message).toContain('重新读取');
    }
  });

  it('mtime 变化 → CONFLICT', () => {
    const result = evaluateRemoteWritePrecheck({
      targetPath: '/a',
      baseline: { ...BASE },
      exists: true,
      current: { mtimeMs: 2000, size: 10 },
      currentType: '-',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('modified');
  });

  it('读后被删除 → replaced 冲突', () => {
    const result = evaluateRemoteWritePrecheck({
      targetPath: '/a',
      baseline: { ...BASE },
      exists: false,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('replaced');
  });

  it('目录/符号链接/特殊文件拒绝直写', () => {
    for (const type of ['d', 'l', 'p', 's', 'c', 'b']) {
      const result = evaluateRemoteWritePrecheck({
        targetPath: '/a',
        exists: true,
        current: { ...BASE },
        currentType: type,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe('unsupported-type');
    }
  });

  it('临时路径与目标同目录、隐藏且带随机串', () => {
    expect(buildRemoteWriteTempPath('/srv/app/note.txt', 'abc123')).toBe(
      '/srv/app/.note.txt.yuna-abc123.tmp',
    );
    expect(buildRemoteWriteTempPath('/note.txt', 'x')).toBe('/.note.txt.yuna-x.tmp');
    expect(buildRemoteWriteTempPath('/srv/a/../b/note.txt', 'x')).toBe('/srv/b/.note.txt.yuna-x.tmp');
  });

  it('版本键按 Profile 与规范化路径隔离', () => {
    expect(remoteWriteVersionKey('p1', '/a/./b')).toBe(remoteWriteVersionKey('p1', '/a/b'));
    expect(remoteWriteVersionKey('p1', '/a/b')).not.toBe(remoteWriteVersionKey('p2', '/a/b'));
  });
});
