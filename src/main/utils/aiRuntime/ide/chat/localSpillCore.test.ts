// info localSpillCore 单测：地址/文件名识别、编号认领、父子共享与 local:// 回读。

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createShellOutputSpillWriter, SHELL_SPILL_THRESHOLD_BYTES } from './commandOutputSpill';
import { IdeLocalUrlHandler, resolveLocalUrlToPath } from './ideLocalUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import {
  createLocalSpillAllocator,
  parseSpillUrl,
  scanMaxSpillId,
  spillFileName,
  spillIdOfFileName,
  spillUrl,
  spillUrlIds,
} from './localSpillCore';

describe('localSpillCore 地址与文件名', () => {
  it('spillUrl 生成 local://N.log', () => {
    expect(spillUrl(7)).toBe('local://7.log');
    expect(spillUrl('12')).toBe('local://12.log');
  });

  it('parseSpillUrl 识别溢出地址与行选择器', () => {
    expect(parseSpillUrl('local://7.log')).toBe(7);
    expect(parseSpillUrl('local://7.log:raw:1-30')).toBe(7);
    expect(parseSpillUrl('  local://3.log  ')).toBe(3);
  });

  it('parseSpillUrl 不把旧 artifact:// 或路径穿越当溢出地址', () => {
    expect(parseSpillUrl('artifact://7')).toBeUndefined();
    expect(parseSpillUrl('local://../7.log')).toBeUndefined();
    expect(parseSpillUrl('local://7.txt')).toBeUndefined();
  });

  it('文件名与编号互为逆映射', () => {
    expect(spillFileName(5)).toBe('5.log');
    expect(spillIdOfFileName('5.log')).toBe(5);
    expect(spillIdOfFileName('5.txt')).toBeUndefined();
    expect(spillIdOfFileName('../5.log')).toBeUndefined();
  });

  it('spillUrlIds 收集自由文本中的溢出编号并去重排序', () => {
    expect(spillUrlIds('见 local://7.log 与 local://3.log，重复 local://7.log')).toEqual([3, 7]);
    expect(spillUrlIds('local://7.log:raw:1-30')).toEqual([7]);
    expect(spillUrlIds('没有引用')).toEqual([]);
  });

  it('spillUrlIds 不把更长文件名或越界编号当作溢出', () => {
    expect(spillUrlIds('local://7.logx')).toEqual([]);
    expect(spillUrlIds('local://7.log.json')).toEqual([]);
    expect(spillUrlIds('local://7.log-1')).toEqual([]);
    expect(spillUrlIds('local://99999999999999999999.log')).toEqual([]);
  });

  it('越界编号的地址与文件名均不被识别', () => {
    expect(parseSpillUrl('local://99999999999999999999.log')).toBeUndefined();
    expect(spillIdOfFileName('99999999999999999999.log')).toBeUndefined();
  });
});

describe('createLocalSpillAllocator 编号认领', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'local-spill-core-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('扫描既有 <N>.log 求最大编号', () => {
    writeFileSync(path.join(root, '1.log'), 'a');
    writeFileSync(path.join(root, '9.log'), 'b');
    writeFileSync(path.join(root, 'notes.txt'), 'c');
    expect(scanMaxSpillId(root)).toBe(9);
  });

  it('跳过模型先写的同名文件，绝不覆盖', () => {
    writeFileSync(path.join(root, '1.log'), 'model-owned');
    const allocator = createLocalSpillAllocator(root);

    const first = allocator.reserve();
    const second = allocator.reserve();

    expect(first.id).toBe('2');
    expect(second.id).toBe('3');
    expect(scanMaxSpillId(root)).toBe(3);
  });

  it('并发认领返回互不重复编号', () => {
    const allocator = createLocalSpillAllocator(root);
    const ids = new Set<string>();
    for (let index = 0; index < 10; index += 1) {
      ids.add(allocator.reserve().id);
    }
    expect(ids.size).toBe(10);
  });
});

describe('溢出地址经 local:// handler 回读', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'local-spill-read-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('新 spill 的 local://N.log 可读取完整文本', async () => {
    const writer = createShellOutputSpillWriter({ sessionId: 'thread-read', localRootOverride: root });
    const payload = 'line-1\nline-2\n' + 'Z'.repeat(SHELL_SPILL_THRESHOLD_BYTES + 10);
    writer?.append(Buffer.from(payload, 'utf8'));
    const result = await writer!.finalizeAsync();

    const handler = new IdeLocalUrlHandler();
    const resource = await handler.resolve(parseInternalUrl(result.logRelPath), {
      localProtocolOptions: { sessionId: 'thread-read', overrideRoot: root },
    });

    expect(resource.content).toBe(payload);
  });

  it('溢出根内路径穿越被拒绝', async () => {
    const handler = new IdeLocalUrlHandler();
    const localOptions = { sessionId: 'thread-read', overrideRoot: root };

    await expect(
      handler.resolve(parseInternalUrl('local://../escape'), { localProtocolOptions: localOptions }),
    ).rejects.toThrow(/traversal/i);
    expect(() => resolveLocalUrlToPath('local://../escape', localOptions)).toThrow(/traversal/i);
  });
});
