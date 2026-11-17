/**
 * @jest-environment node
 */
// 调试包落盘单测：大小裁剪、保留清理、文件名安全与失败降级

import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildDebugBundle, serializeDebugBundle } from '../debugBundleCore';
import {
  DEBUG_BUNDLE_MAX_BYTES_DEFAULT,
  DEBUG_BUNDLE_MAX_FILES_DEFAULT,
  resolveDebugBundleLimits,
  trimDebugBundleForSize,
} from '../debugBundleStoreCore';
import {
  debugBundleFileStem,
  pruneDebugBundles,
  writeDebugBundleToDir,
} from '../debugBundleFileStore';

/** 固定时间戳（13 位，符合保留策略文件名形态） */
const FIXED_NOW = 1_700_000_000_000;

/** 生成可裁剪的大调试包 */
function sampleBundle() {
  return buildDebugBundle(
    {
      events: Array.from({ length: 80 }, (_, index) => ({
        event: `e${index}`,
        payloadPreview: 'x'.repeat(200),
      })),
      spans: Array.from({ length: 60 }, (_, index) => ({ name: `s${index}`, value: 'y'.repeat(100) })),
      errors: Array.from({ length: 20 }, (_, index) => `error ${index} ${'z'.repeat(100)}`),
      notes: Array.from({ length: 20 }, (_, index) => `note ${index} ${'n'.repeat(100)}`),
    },
    () => FIXED_NOW,
  );
}

describe('落盘上限解析', () => {
  it('环境变量合法时生效', () => {
    const limits = resolveDebugBundleLimits({
      YUNA_RUNTIME_DEBUG_MAX_BYTES: '4096',
      YUNA_RUNTIME_DEBUG_MAX_FILES: '3',
      YUNA_RUNTIME_DEBUG_MAX_AGE_HOURS: '2',
    });
    expect(limits).toEqual({ maxBytes: 4096, maxFiles: 3, maxAgeMs: 2 * 3_600_000 });
  });

  it('非法值与缺失回落到默认值', () => {
    const limits = resolveDebugBundleLimits({
      YUNA_RUNTIME_DEBUG_MAX_BYTES: 'abc',
      YUNA_RUNTIME_DEBUG_MAX_FILES: '0',
      YUNA_RUNTIME_DEBUG_MAX_AGE_HOURS: '-1',
    });
    expect(limits.maxBytes).toBe(DEBUG_BUNDLE_MAX_BYTES_DEFAULT);
    expect(limits.maxFiles).toBe(DEBUG_BUNDLE_MAX_FILES_DEFAULT);
    expect(limits.maxAgeMs).toBe(7 * 24 * 3_600_000);
  });
});

describe('按大小裁剪', () => {
  it('超限时丢弃最旧条目并记录裁剪计数', () => {
    const result = trimDebugBundleForSize({ bundle: sampleBundle(), maxBytes: 4096 });
    expect(result.trimmed).toBe(true);
    expect(result.bundle.events.length).toBeLessThan(80);
    expect(result.bundle.truncation?.events).toBeGreaterThan(0);
    const size = Buffer.byteLength(serializeDebugBundle(result.bundle), 'utf8');
    expect(size).toBeLessThanOrEqual(4096);
  });

  it('未超限时原样返回且不标记裁剪', () => {
    const bundle = buildDebugBundle({ events: [{ event: 'a' }] }, () => FIXED_NOW);
    const result = trimDebugBundleForSize({ bundle, maxBytes: 16 * 1024 });
    expect(result.trimmed).toBe(false);
    expect(result.bundle.events).toHaveLength(1);
  });
});

describe('保留清理', () => {
  it('按保留时长与数量删除旧包且保留无关文件', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'debug-prune-'));
    const now = FIXED_NOW;
    const agesMinutes = [120, 90, 10, 5, 1];
    for (let index = 0; index < agesMinutes.length; index += 1) {
      const file = path.join(dir, `thread-${now - index}.json`);
      await writeFile(file, '{}', 'utf8');
      const at = new Date(now - agesMinutes[index] * 60_000);
      await utimes(file, at, at);
    }
    await writeFile(path.join(dir, 'notes.txt'), 'keep', 'utf8');
    await writeFile(path.join(dir, 'other.json'), '{}', 'utf8');

    const removed = await pruneDebugBundles({
      dir,
      limits: { maxBytes: 4096, maxFiles: 3, maxAgeMs: 3_600_000 },
      now: () => now,
      reserveSlots: 1,
    });
    expect(removed).toBe(3);
    const left = (await readdir(dir)).sort();
    expect(left).toContain('notes.txt');
    expect(left).toContain('other.json');
    expect(left.filter((name) => /-\d{10,}\.json$/.test(name))).toHaveLength(2);
    await rm(dir, { recursive: true, force: true });
  });
});

describe('写盘与失败降级', () => {
  it('线程 id 被安全化为目录内文件名', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'debug-write-'));
    const result = await writeDebugBundleToDir({
      dir,
      threadId: '../../evil',
      bundle: sampleBundle(),
      limits: { maxBytes: 64 * 1024, maxFiles: 20, maxAgeMs: 7 * 24 * 3_600_000 },
      now: () => FIXED_NOW,
    });
    expect(result.degraded).toBe(false);
    expect(result.path && path.dirname(result.path)).toBe(dir);
    expect(path.basename(result.path as string)).toBe(`evil-${FIXED_NOW}.json`);
    await rm(dir, { recursive: true, force: true });
  });

  it('序列化失败时降级写入最小包', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'debug-degrade-'));
    const result = await writeDebugBundleToDir({
      dir,
      threadId: 't1',
      bundle: sampleBundle(),
      limits: { maxBytes: 64 * 1024, maxFiles: 20, maxAgeMs: 7 * 24 * 3_600_000 },
      now: () => FIXED_NOW,
      serialize: (bundle) => {
        if (bundle.events.length > 0) {
          throw new Error('serialize failed');
        }
        return serializeDebugBundle(bundle);
      },
    });
    expect(result.degraded).toBe(true);
    expect(result.path).toBeTruthy();
    const raw = await readFile(result.path as string, 'utf8');
    expect(raw).toContain('degraded=bundle-failed');
    await rm(dir, { recursive: true, force: true });
  });

  it('目录不可写时返回空路径且不抛错', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'debug-fail-'));
    const filePath = path.join(dir, 'not-a-dir');
    await writeFile(filePath, 'x', 'utf8');
    const result = await writeDebugBundleToDir({
      dir: filePath,
      threadId: 't1',
      bundle: sampleBundle(),
      limits: { maxBytes: 64 * 1024, maxFiles: 20, maxAgeMs: 7 * 24 * 3_600_000 },
      now: () => FIXED_NOW,
    });
    expect(result.path).toBeNull();
    expect(result.degraded).toBe(true);
    await rm(dir, { recursive: true, force: true });
  });

  it('落盘内容不超过上限', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'debug-cap-'));
    const maxBytes = 2048;
    const result = await writeDebugBundleToDir({
      dir,
      threadId: 't1',
      bundle: sampleBundle(),
      limits: { maxBytes, maxFiles: 20, maxAgeMs: 7 * 24 * 3_600_000 },
      now: () => FIXED_NOW,
    });
    expect(result.trimmed).toBe(true);
    const raw = await readFile(result.path as string, 'utf8');
    expect(Buffer.byteLength(raw, 'utf8')).toBeLessThanOrEqual(maxBytes);
    await rm(dir, { recursive: true, force: true });
  });
});

describe('文件名安全化', () => {
  it('剥离路径分隔与首部点号', () => {
    expect(debugBundleFileStem('../../evil')).toBe('evil');
    expect(debugBundleFileStem('')).toBe('thread');
    expect(debugBundleFileStem('a/b\\c')).toBe('a_b_c');
  });
});
