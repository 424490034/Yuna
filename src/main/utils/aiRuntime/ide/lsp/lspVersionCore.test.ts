/**
 * lspVersionCore 测试 — 文档版本号纯核心：内容不变复用、变化递增、新文件递增
 */
import { nextSnapshotVersion, UNSNAPSHOT_VERSION } from './lspVersionCore';

/** 构造快照条目（测试辅助） */
function entry(version: number, content: string) {
  return { version, content };
}

describe('nextSnapshotVersion', () => {
  it('内容未变：复用旧 version，seq 不递增', () => {
    const prev = entry(7, 'const a = 1;\n');
    const r = nextSnapshotVersion(prev, 'const a = 1;\n', 100);
    expect(r).toEqual({ version: 7, seq: 100 });
  });

  it('内容变化：version 取递增后 seq，seq 同步递增', () => {
    const prev = entry(7, 'const a = 1;\n');
    const r = nextSnapshotVersion(prev, 'const a = 2;\n', 100);
    expect(r).toEqual({ version: 101, seq: 101 });
  });

  it('无旧条目（新文件）：version 取递增后 seq', () => {
    const r = nextSnapshotVersion(null, 'const b = 1;\n', 41);
    expect(r).toEqual({ version: 42, seq: 42 });
  });

  it('连续多次变化：version 严格单调递增', () => {
    let seq = 10;
    let cur = entry(nextSnapshotVersion(null, 'v1', seq).version, 'v1');
    seq = nextSnapshotVersion(null, 'v1', seq).seq;
    for (const content of ['v2', 'v3', 'v4']) {
      const r = nextSnapshotVersion(cur, content, seq);
      cur = entry(r.version, content);
      seq = r.seq;
      expect(r.version).toBeGreaterThan(cur.version - 1);
      expect(r.version).toBe(seq);
    }
    expect(cur.version).toBe(14);
  });

  it('字符串恒等语义：内容变量引用不同但值相同仍复用 version', () => {
    const prev = entry(3, 'x'.repeat(1024));
    const r = nextSnapshotVersion(prev, 'x'.repeat(1024), 55);
    expect(r).toEqual({ version: 3, seq: 55 });
  });

  it('UNSNAPSHOT_VERSION 为固定字符串（未快照文件回落语义）', () => {
    expect(typeof UNSNAPSHOT_VERSION).toBe('string');
  });
});
