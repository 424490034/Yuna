/**
 * 附件 dataUrl 缓存核心单测：键构造、LRU 淘汰、失效与 provider 隔离。
 *
 * @jest-environment node
 */

import {
  buildAttachmentCacheKey,
  buildAttachmentProviderCacheKey,
  createAttachmentDataUrlCache,
  type AttachmentDataUrlCacheEntry,
} from '../attachmentDataUrlCacheCore';

/** 构造缓存条目 */
function entry(
  relPath: string,
  mtimeMs: number,
  dataUrl: string,
  options: { providerKey?: string; size?: number; sha?: string } = {},
): AttachmentDataUrlCacheEntry {
  const providerKey = options.providerKey ?? 'default';
  return {
    key: buildAttachmentCacheKey({
      relPath,
      mtimeMs,
      size: options.size ?? 1,
      providerKey,
    }),
    dataUrl,
    diskSha256: options.sha ?? 'sha-1',
    mtimeMs,
    size: options.size ?? 1,
    byteLength: dataUrl.length,
  };
}

describe('附件缓存键', () => {
  it('provider 身份各维度参与键，缺省为 default', () => {
    expect(buildAttachmentProviderCacheKey()).toBe('default');
    expect(
      buildAttachmentProviderCacheKey({ vendorId: 'anthropic', modelId: 'm1' }),
    ).not.toBe(
      buildAttachmentProviderCacheKey({ vendorId: 'deepseek', modelId: 'm1' }),
    );
  });

  it('mtime/size/provider 任一变化即生成不同键', () => {
    const base = { relPath: '.yuna/ide-attachments/a.png', mtimeMs: 1, size: 10, providerKey: 'p' };
    const key = buildAttachmentCacheKey(base);
    expect(buildAttachmentCacheKey({ ...base, mtimeMs: 2 })).not.toBe(key);
    expect(buildAttachmentCacheKey({ ...base, size: 11 })).not.toBe(key);
    expect(buildAttachmentCacheKey({ ...base, providerKey: 'q' })).not.toBe(key);
  });
});

describe('附件 dataUrl 缓存', () => {
  it('命中刷新最近使用，超条目数按最久未用淘汰', () => {
    const cache = createAttachmentDataUrlCache({ maxEntries: 2 });
    const a = entry('a.png', 1, 'A');
    const b = entry('b.png', 1, 'B');
    const c = entry('c.png', 1, 'C');
    cache.set(a);
    cache.set(b);
    // info 访问 a 后 b 成为最久未用
    expect(cache.get(a.key)?.dataUrl).toBe('A');
    cache.set(c);
    expect(cache.get(a.key)?.dataUrl).toBe('A');
    expect(cache.get(b.key)).toBeUndefined();
    expect(cache.get(c.key)?.dataUrl).toBe('C');
  });

  it('总字节超限时淘汰最久未用', () => {
    const cache = createAttachmentDataUrlCache({ maxEntries: 10, maxTotalBytes: 10 });
    const a = entry('a.png', 1, 'AAAA', { size: 1 });
    const b = entry('b.png', 1, 'BBBB', { size: 1 });
    const c = entry('c.png', 1, 'CCCC', { size: 1 });
    cache.set(a);
    cache.set(b);
    cache.set(c);
    expect(cache.totalBytes()).toBeLessThanOrEqual(10);
    expect(cache.get(a.key)).toBeUndefined();
    expect(cache.get(c.key)).toBeDefined();
  });

  it('单条超过总容量上限时拒绝缓存', () => {
    const cache = createAttachmentDataUrlCache({ maxEntries: 10, maxTotalBytes: 4 });
    const big = entry('big.png', 1, 'XXXXX', { size: 1 });
    cache.set(big);
    expect(cache.get(big.key)).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it('按 relPath 失效会清理该附件所有 mtime/provider 变体', () => {
    const cache = createAttachmentDataUrlCache();
    const path = '.yuna/ide-attachments/a.png';
    cache.set(entry(path, 1, 'A1', { providerKey: 'p1' }));
    cache.set(entry(path, 2, 'A2', { providerKey: 'p2' }));
    cache.set(entry('.yuna/ide-attachments/b.png', 1, 'B'));
    expect(cache.invalidateByRelPath(path)).toBe(2);
    expect(cache.size()).toBe(1);
  });
});
