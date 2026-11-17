/**
 * blobGcCore 测试 — blob 引用收集与孤儿判定（TDD，AG5）。
 */
import { describe, expect, it } from '@jest/globals';

import {
  collectBlobHashesFromText,
  selectOrphanBlobHashes,
} from '../blobGcCore';

/** 构造 64 位哈希 */
function hash(seed: string): string {
  return seed.repeat(64).slice(0, 64);
}

describe('collectBlobHashesFromText', () => {
  it('兼容 blob:// 与 blob:sha256: 两种引用写法', () => {
    const first = hash('a');
    const second = hash('b');
    const hashes = collectBlobHashesFromText(
      `{"image":"blob://${first}"} 另见 blob:sha256:${second}`,
    );
    expect([...hashes].sort()).toEqual([first, second].sort());
  });

  it('忽略非法哈希与非引用文本', () => {
    const valid = 'a'.repeat(64);
    const hashes = collectBlobHashesFromText(`blob://short blob://ABCDEF blob://${valid}`);
    expect([...hashes]).toEqual([valid]);
  });
});

describe('selectOrphanBlobHashes', () => {
  it('只选未被引用且超过写保护的 blob', () => {
    const referenced = hash('1');
    const stale = hash('2');
    const fresh = hash('3');
    const now = 10_000_000;
    const orphans = selectOrphanBlobHashes({
      referenced: new Set([referenced]),
      candidates: [
        { hash: referenced, mtimeMs: now - 600_000 },
        { hash: stale, mtimeMs: now - 600_000 },
        { hash: fresh, mtimeMs: now - 1_000 },
      ],
      now,
      graceMs: 60_000,
    });
    expect(orphans).toEqual([stale]);
  });

  it('全部被引用时无孤儿', () => {
    const first = hash('4');
    expect(
      selectOrphanBlobHashes({
        referenced: new Set([first]),
        candidates: [{ hash: first, mtimeMs: 0 }],
        now: 120_000,
        graceMs: 60_000,
      }),
    ).toEqual([]);
  });
});
