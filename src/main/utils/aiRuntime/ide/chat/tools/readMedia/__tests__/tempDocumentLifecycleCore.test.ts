/**
 * tempDocumentLifecycleCore 测试 — TTL 与容量回收计划。
 */
import {
  planTempDocumentCleanup,
  sanitizeTempDocumentName,
  type TempDocumentMeta,
} from '../tempDocumentLifecycleCore';

/** 构造文档元信息 */
function doc(name: string, bytes: number, mtimeMs: number): TempDocumentMeta {
  return { name, bytes, mtimeMs };
}

describe('planTempDocumentCleanup', () => {
  const now = Date.parse('2026-10-21T00:00:00Z');
  const hour = 60 * 60 * 1000;

  it('超过保留期的文档进入过期列表', () => {
    const plan = planTempDocumentCleanup({
      documents: [doc('old.txt', 10, now - 2 * hour), doc('fresh.txt', 10, now - hour / 2)],
      nowMs: now,
      ttlMs: hour,
    });
    expect(plan.expired).toEqual(['old.txt']);
    expect(plan.overflow).toEqual([]);
  });

  it('未来修改时间不按过期处理', () => {
    const plan = planTempDocumentCleanup({
      documents: [doc('future.txt', 10, now + hour)],
      nowMs: now,
      ttlMs: hour,
    });
    expect(plan.expired).toEqual([]);
  });

  it('数量超限淘汰最旧文档', () => {
    const plan = planTempDocumentCleanup({
      documents: [
        doc('a.txt', 10, now - 3 * hour),
        doc('b.txt', 10, now - 2 * hour),
        doc('c.txt', 10, now - hour),
      ],
      nowMs: now,
      ttlMs: 24 * hour,
      maxCount: 2,
    });
    expect(plan.overflow).toEqual(['a.txt']);
  });

  it('总字节超限连续淘汰直到满足上限', () => {
    const plan = planTempDocumentCleanup({
      documents: [
        doc('a.txt', 6, now - 3 * hour),
        doc('b.txt', 6, now - 2 * hour),
        doc('c.txt', 6, now - hour),
      ],
      nowMs: now,
      ttlMs: 24 * hour,
      maxCount: 10,
      maxTotalBytes: 10,
    });
    expect(plan.overflow).toEqual(['a.txt', 'b.txt']);
  });

  it('过期文档不重复计入容量淘汰', () => {
    const plan = planTempDocumentCleanup({
      documents: [doc('old.txt', 100, now - 2 * hour), doc('new.txt', 10, now - hour / 2)],
      nowMs: now,
      ttlMs: hour,
      maxTotalBytes: 10,
    });
    expect(plan.expired).toEqual(['old.txt']);
    expect(plan.overflow).toEqual([]);
  });
});

describe('sanitizeTempDocumentName', () => {
  it('去掉目录段与非法字符', () => {
    expect(sanitizeTempDocumentName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeTempDocumentName('a b:c.txt')).toBe('a-b-c.txt');
  });

  it('空名回退并规避 Windows 保留名', () => {
    expect(sanitizeTempDocumentName('')).toBe('document');
    expect(sanitizeTempDocumentName('CON.txt')).toBe('_CON.txt');
  });
});
