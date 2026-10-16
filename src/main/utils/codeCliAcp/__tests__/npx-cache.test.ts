// info npx-cache 测试：_npx/<hash> 路径解析与缓存存在性判定（锚定已知 hash）

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { computedNpxCacheEntry, isNpxPackageCached, npmNpxCacheHash } from '../npx-cache';

// info 已知包集对应的固定 hash（@xai-official/grok@0.2.102）
const PINNED_PACKAGE = '@xai-official/grok@0.2.102';
const PINNED_HASH = 'c16927192d2e8dc3';

describe('npx-cache', () => {
  it('hash 与已知包集一致', () => {
    expect(npmNpxCacheHash([PINNED_PACKAGE])).toBe(PINNED_HASH);
  });

  it('hash 对包序不敏感（排序后计算）', () => {
    expect(npmNpxCacheHash(['b', 'a'])).toBe(npmNpxCacheHash(['a', 'b']));
  });

  it('computedNpxCacheEntry 解析位置参数包', () => {
    const entry = computedNpxCacheEntry({
      command: 'npx',
      args: ['-y', PINNED_PACKAGE, 'agent', 'stdio'],
      env: { npm_config_cache: 'C:\\cache' },
    });
    expect(entry).toBe(join('C:\\cache', '_npx', PINNED_HASH));
  });

  it('computedNpxCacheEntry 解析 --package 显式包', () => {
    const entry = computedNpxCacheEntry({
      command: 'npx',
      args: ['-y', '--package', PINNED_PACKAGE, 'bin'],
      env: { npm_config_cache: 'C:\\cache' },
    });
    expect(entry).toBe(join('C:\\cache', '_npx', PINNED_HASH));
  });

  it('缺 npm_config_cache 时不可判定（返回 null）', () => {
    expect(computedNpxCacheEntry({ command: 'npx', args: ['-y', PINNED_PACKAGE] })).toBeNull();
    expect(isNpxPackageCached({ command: 'npx', args: ['-y', PINNED_PACKAGE] })).toBeUndefined();
  });

  it('非 npx 命令不可判定', () => {
    expect(computedNpxCacheEntry({ command: 'omp', args: ['acp'], env: { npm_config_cache: 'x' } })).toBeNull();
  });

  it('缓存目录存在时判定已缓存', () => {
    const root = mkdtempSync(join(tmpdir(), 'npx-cache-'));
    try {
      const spec = { command: 'npx', args: ['-y', PINNED_PACKAGE], env: { npm_config_cache: root } };
      expect(isNpxPackageCached(spec)).toBe(false);
      mkdirSync(join(root, '_npx', PINNED_HASH), { recursive: true });
      expect(isNpxPackageCached(spec)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
