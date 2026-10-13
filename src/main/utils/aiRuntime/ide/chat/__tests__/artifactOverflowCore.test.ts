/**
 * artifactOverflowCore 测试 — 编号分配 / 文件名解析 / 头尾裁剪
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ARTIFACT_TRUNCATED_NOTICE,
  DEFAULT_ARTIFACT_CAPPING,
  DEFAULT_ARTIFACT_HEAD_BYTES,
  DEFAULT_ARTIFACT_MAX_BYTES,
  capArtifactBuffer,
  createArtifactIdAllocator,
  parseArtifactFileName,
  readCappedArtifactFile,
  sanitizeArtifactToolType,
  scanMaxArtifactId,
} from '../artifactOverflowCore';

describe('sanitizeArtifactToolType', () => {
  it('非 [A-Za-z0-9_-] 折叠为下划线并去首尾下划线', () => {
    expect(sanitizeArtifactToolType('run command')).toBe('run_command');
    expect(sanitizeArtifactToolType('__a.b__')).toBe('a_b');
  });

  it('空值回落 tool，超长截断至 64', () => {
    expect(sanitizeArtifactToolType('')).toBe('tool');
    expect(sanitizeArtifactToolType('!@#')).toBe('tool');
    expect(sanitizeArtifactToolType('x'.repeat(100)).length).toBe(64);
  });
});

describe('parseArtifactFileName', () => {
  it('仅解析 <id>.<type>.log 形态', () => {
    expect(parseArtifactFileName('3.shell.log')).toBe(3);
    expect(parseArtifactFileName('12.run_command.log')).toBe(12);
    expect(parseArtifactFileName('cmd-1.log')).toBeNull();
    expect(parseArtifactFileName('3.shell.txt')).toBeNull();
  });
});

describe('scanMaxArtifactId / createArtifactIdAllocator', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'artifact-core-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('目录缺失时最大编号为 -1', () => {
    expect(scanMaxArtifactId(path.join(dir, 'missing'))).toBe(-1);
  });

  it('扫描既有文件求最大编号（忽略非编号命名）', () => {
    writeFileSync(path.join(dir, '2.shell.log'), 'a');
    writeFileSync(path.join(dir, '7.gh.log'), 'b');
    writeFileSync(path.join(dir, 'cmd-9.log'), 'c');
    expect(scanMaxArtifactId(dir)).toBe(7);
  });

  it('同步分配从 max + 1 起单调递增（resume 不覆盖旧文件）', () => {
    writeFileSync(path.join(dir, '4.shell.log'), 'a');
    const allocator = createArtifactIdAllocator(dir);
    expect(allocator.reserveSync()).toBe('5');
    expect(allocator.reserveSync()).toBe('6');
    expect(allocator.peekNext()).toBe(7);
  });

  it('并发首次分配共享初始化：编号唯一且连续', async () => {
    writeFileSync(path.join(dir, '2.shell.log'), 'a');
    const allocator = createArtifactIdAllocator(dir);
    const ids = await Promise.all([
      allocator.reserve(),
      allocator.reserve(),
      allocator.reserve(),
    ]);
    expect(ids).toEqual(['3', '4', '5']);
    expect(new Set(ids).size).toBe(3);
  });

  it('同步与异步混用不重复发号', async () => {
    const allocator = createArtifactIdAllocator(dir);
    const syncId = allocator.reserveSync();
    const asyncId = await allocator.reserve();
    expect(syncId).not.toBe(asyncId);
  });
});

describe('capArtifactBuffer', () => {
  it('未超上限原样返回', () => {
    const buf = Buffer.from('hello');
    const capped = capArtifactBuffer(buf, { maxBytes: 100, headBytes: 10 });
    expect(capped.truncated).toBe(false);
    expect(capped.elidedBytes).toBe(0);
    expect(capped.buffer).toBe(buf);
  });

  it('超上限保留头窗口 + 尾部，中间插入截断提示并上报裁剪字节', () => {
    const full = Buffer.from('A'.repeat(500) + 'B'.repeat(500));
    const capped = capArtifactBuffer(full, { maxBytes: 300, headBytes: 100 });
    expect(capped.truncated).toBe(true);
    const notice = Buffer.from(ARTIFACT_TRUNCATED_NOTICE, 'utf8');
    const headBytes = 100;
    const tailBytes = 300 - headBytes - notice.length;
    expect(capped.elidedBytes).toBe(1000 - headBytes - tailBytes);
    expect(capped.buffer.subarray(0, headBytes).toString()).toBe('A'.repeat(headBytes));
    expect(capped.buffer.toString().includes('ARTIFACT TRUNCATED')).toBe(true);
  });

  it('maxBytes 为 0 视为不限制', () => {
    const full = Buffer.from('x'.repeat(100));
    expect(capArtifactBuffer(full, { maxBytes: 0, headBytes: 10 }).truncated).toBe(false);
  });

  it('默认上限为 16MiB、头窗口 3MiB', () => {
    expect(DEFAULT_ARTIFACT_MAX_BYTES).toBe(16 * 1024 * 1024);
    expect(DEFAULT_ARTIFACT_HEAD_BYTES).toBe(3 * 1024 * 1024);
    expect(DEFAULT_ARTIFACT_CAPPING.maxBytes).toBe(DEFAULT_ARTIFACT_MAX_BYTES);
  });
});

describe('readCappedArtifactFile', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'artifact-cap-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('未超上限读全量', () => {
    const filePath = path.join(dir, 'a.log');
    writeFileSync(filePath, 'small-content');
    const capped = readCappedArtifactFile(filePath, { maxBytes: 1000, headBytes: 100 });
    expect(capped.truncated).toBe(false);
    expect(capped.buffer.toString()).toBe('small-content');
  });

  it('超上限只读头窗口与尾部，不载入全量', () => {
    const filePath = path.join(dir, 'b.log');
    const full = 'A'.repeat(500) + 'B'.repeat(500);
    writeFileSync(filePath, full);
    const capped = readCappedArtifactFile(filePath, { maxBytes: 300, headBytes: 100 });
    expect(capped.truncated).toBe(true);
    expect(capped.buffer.length).toBeLessThan(400);
    expect(capped.elidedBytes).toBeGreaterThan(0);
    expect(capped.buffer.subarray(0, 100).toString()).toBe('A'.repeat(100));
  });
});
