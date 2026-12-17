/**
 * @jest-environment node
 */
/**
 * 共享纹理导入缓存测试：复用同一纹理、释放重复句柄、导入失败回收、clear 退役与超额驱逐。
 */
import {
  IMPORT_CACHE_ENTRIES,
  SharedTextureImportCache,
  type CachedTextureInfo,
} from '../importCache';

/** 测试用纹理导入替身 */
interface FakeImported {
  /** 已设置过的释放令牌 */
  tokens: unknown[];
  /** 是否已释放 */
  released: boolean;
  /** 设置释放同步令牌 */
  setReleaseSyncToken: (token: unknown) => void;
  /** 释放导入 */
  release: () => void;
}

/** 构造导入替身 */
function makeImported(): FakeImported {
  const imported: FakeImported = {
    tokens: [],
    released: false,
    setReleaseSyncToken: (token) => {
      imported.tokens.push(token);
    },
    release: () => {
      imported.released = true;
    },
  };
  return imported;
}

/** 测试用绑定替身 */
function makeBindings(same: boolean): {
  bindings: { sameTexture: (a: Buffer, b: Buffer) => boolean; release: (handle: Buffer) => void };
  releases: Buffer[];
  calls: Buffer[][];
} {
  const releases: Buffer[] = [];
  const calls: Buffer[][] = [];
  return {
    bindings: {
      sameTexture: (first, second) => {
        calls.push([first, second]);
        return same;
      },
      release: (handle) => {
        releases.push(handle);
      },
    },
    releases,
    calls,
  };
}

/** 默认像素描述 */
const TEXTURE: CachedTextureInfo = { width: 64, height: 32, pixelFormat: 'bgra' };

describe('SharedTextureImportCache', () => {
  it('新纹理先导入，再次获取同纹理时复用并释放重复句柄', () => {
    const { bindings, releases } = makeBindings(true);
    const imported = makeImported();
    const importTexture = jest.fn(() => imported as unknown as Electron.SharedTextureImportedSubtle);
    const cache = new SharedTextureImportCache(bindings, importTexture);
    const firstHandle = Buffer.from([1]);
    const secondHandle = Buffer.from([2]);
    const first = cache.acquire(firstHandle, TEXTURE);
    const second = cache.acquire(secondHandle, TEXTURE);
    expect(importTexture).toHaveBeenCalledTimes(1);
    expect(releases).toEqual([secondHandle]);
    expect(second.imported).toBe(first.imported);
    expect(cache.size).toBe(1);
    first.release();
    second.release();
    cache.clear();
    expect(imported.released).toBe(true);
    expect(releases).toContain(firstHandle);
  });

  it('导入失败时先释放句柄再抛出', () => {
    const { bindings, releases } = makeBindings(false);
    const cache = new SharedTextureImportCache(bindings, () => {
      throw new Error('导入失败');
    });
    const handle = Buffer.from([3]);
    expect(() => cache.acquire(handle, TEXTURE)).toThrow('导入失败');
    expect(releases).toEqual([handle]);
    expect(cache.size).toBe(0);
  });

  it('clear 时租用中的条目退役并在释放后丢弃，空闲条目立即丢弃', () => {
    const { bindings, releases } = makeBindings(false);
    const created: FakeImported[] = [];
    const cache = new SharedTextureImportCache(bindings, () => {
      const imported = makeImported();
      created.push(imported);
      return imported as unknown as Electron.SharedTextureImportedSubtle;
    });
    const leasedHandle = Buffer.from([4]);
    const idleHandle = Buffer.from([5]);
    const lease = cache.acquire(leasedHandle, TEXTURE);
    const other = cache.acquire(idleHandle, TEXTURE);
    lease.delivered({ syncToken: 'token-1' } as Electron.SharedTextureSyncToken);
    other.release();
    cache.clear();
    expect(created[0].released).toBe(false);
    expect(created[1].released).toBe(true);
    lease.release();
    expect(created[0].tokens).toHaveLength(1);
    expect(created[0].released).toBe(true);
    expect(releases).toHaveLength(2);
    expect(releases).toContain(leasedHandle);
    expect(releases).toContain(idleHandle);
  });

  it('超出上限时驱逐最久未使用的空闲条目', () => {
    const { bindings, releases } = makeBindings(false);
    const cache = new SharedTextureImportCache(bindings, () => makeImported() as unknown as Electron.SharedTextureImportedSubtle);
    const handles: Buffer[] = [];
    for (let index = 0; index < IMPORT_CACHE_ENTRIES; index += 1) {
      const handle = Buffer.from([index]);
      handles.push(handle);
      const lease = cache.acquire(handle, TEXTURE);
      lease.delivered({ syncToken: `t-${index}` } as Electron.SharedTextureSyncToken);
      lease.release();
    }
    const nextHandle = Buffer.from([99]);
    const nextLease = cache.acquire(nextHandle, TEXTURE);
    nextLease.release();
    expect(cache.size).toBe(IMPORT_CACHE_ENTRIES);
    expect(releases).toContain(handles[0]);
    cache.clear();
  });
});
