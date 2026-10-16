// info npx-repair 测试：损坏特征命中 / stderr 路径解析 / 清理自愈 / 正常 stderr 不修复

import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  planNpxCacheRepair,
  hasCorruptNpxSignal,
  findNpxCacheEntryInStderr,
  repairNpxCache,
} from '../npx-repair';

describe('hasCorruptNpxSignal', () => {
  it('须同时含 _npx 与强损坏信号', () => {
    expect(hasCorruptNpxSignal('npm error enoent ... /cache/_npx/c16927192d2e8dc3/package.json')).toBe(true);
    expect(hasCorruptNpxSignal('_npx only, no signal')).toBe(false);
    expect(hasCorruptNpxSignal('enoent without npx')).toBe(false);
  });
});

describe('findNpxCacheEntryInStderr', () => {
  it('截断于 16 位 hash', () => {
    const stderr = 'npm error path /tmp/a/runtime/node/cache/_npx/c16927192d2e8dc3/package.json';
    expect(findNpxCacheEntryInStderr(stderr)).toBe('/tmp/a/runtime/node/cache/_npx/c16927192d2e8dc3');
    expect(findNpxCacheEntryInStderr('no marker')).toBeNull();
  });
});

describe('repairNpxCache', () => {
  it('命中强损坏信号时清理按 spec 计算的条目', () => {
    const root = mkdtempSync(join(tmpdir(), 'npx-repair-'));
    try {
      const entry = join(root, '_npx', 'c16927192d2e8dc3');
      mkdirSync(entry, { recursive: true });
      const spec = { command: 'npx', args: ['-y', '@xai-official/grok@0.2.102'], env: { npm_config_cache: root } };
      const repaired = repairNpxCache(spec, 'npm error enoent /cache/_npx/c16927192d2e8dc3');
      expect(repaired).toBe(entry);
      expect(existsSync(entry)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('无强损坏信号时不清理（返回 null）', () => {
    const root = mkdtempSync(join(tmpdir(), 'npx-repair-'));
    try {
      const entry = join(root, '_npx', 'c16927192d2e8dc3');
      mkdirSync(entry, { recursive: true });
      const spec = { command: 'npx', args: ['-y', '@xai-official/grok@0.2.102'], env: { npm_config_cache: root } };
      expect(repairNpxCache(spec, 'just _npx mention')).toBeNull();
      expect(existsSync(entry)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('planNpxCacheRepair', () => {
  it('命中 npx 缓存路径错误', () => {
    const plan = planNpxCacheRepair('Error: ENOENT ... /home/u/.npm/_npx/ab12/node_modules');
    expect(plan.shouldRepair).toBe(true);
    expect(plan.reason).toBe('npx_cache_path_error');
  });

  it('命中完整性错误', () => {
    expect(planNpxCacheRepair('npm ERR! code EINTEGRITY').shouldRepair).toBe(true);
  });

  it('普通 stderr 不修复', () => {
    expect(planNpxCacheRepair('info: starting agent...').shouldRepair).toBe(false);
    expect(planNpxCacheRepair('').shouldRepair).toBe(false);
  });
});
