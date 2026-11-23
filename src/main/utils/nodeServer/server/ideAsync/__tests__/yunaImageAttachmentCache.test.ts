/**
 * yuna 附件 dataUrl 缓存单测：跨轮命中、stale 复用与 mtime 失效。
 *
 * @jest-environment node
 */

import './helpers/messagePortPolyfill';

// info electron app.getPath 由测试持有可变 userData
let mockUserData = '';
jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => mockUserData) },
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resetAttachmentDataUrlCacheForTest } from '../../../../aiRuntime/core/attachmentDataUrlCacheCore';
import {
  copyIntoYunaAttachmentDir,
  readYunaAttachmentDataUrlFrom,
  resolveYunaAttachmentAbsPath,
} from '../yunaImageAttachmentCore';

/** 1x1 PNG（最小合法图片字节） */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

let dir = '';

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-attach-cache-'));
  mockUserData = dir;
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

beforeEach(() => {
  resetAttachmentDataUrlCacheForTest();
  jest.restoreAllMocks();
});

/** 落盘一个可读附件 */
async function seedAttachment(name: string): Promise<string> {
  const src = path.join(dir, `${name}-src.png`);
  await fs.writeFile(src, TINY_PNG);
  const rel = await copyIntoYunaAttachmentDir(dir, src);
  if (!rel) {
    throw new Error('附件拷贝失败');
  }
  return rel;
}

describe('yuna 附件 dataUrl 缓存', () => {
  it('同文件跨轮命中：第二次读取不再读盘且 stale 按指纹重算', async () => {
    const rel = await seedAttachment('hit');
    const ok = await readYunaAttachmentDataUrlFrom(dir, rel);
    expect(ok.dataUrl).toMatch(/^data:image\/png;base64,/);

    const readSpy = jest.spyOn(fs, 'readFile');
    const second = await readYunaAttachmentDataUrlFrom(dir, rel);
    expect(second.dataUrl).toBe(ok.dataUrl);
    expect(readSpy).not.toHaveBeenCalled();

    // info 期望指纹不符视为内容可能变化：回读磁盘并标记 stale
    const stale = await readYunaAttachmentDataUrlFrom(dir, rel, 'deadbeef');
    expect(stale.dataUrl).toBe(ok.dataUrl);
    expect(stale.stale).toBe(true);
    expect(readSpy).toHaveBeenCalledTimes(1);
  });

  it('文件 mtime 变化后缓存失效并重新读取', async () => {
    const rel = await seedAttachment('invalidate');
    const first = await readYunaAttachmentDataUrlFrom(dir, rel);
    expect(first.dataUrl).toMatch(/^data:image\/png;base64,/);

    const abs = resolveYunaAttachmentAbsPath(dir, rel);
    expect(abs).not.toBeNull();
    const future = new Date(Date.now() + 5_000);
    await fs.utimes(abs as string, future, future);

    const readSpy = jest.spyOn(fs, 'readFile');
    const second = await readYunaAttachmentDataUrlFrom(dir, rel);
    expect(readSpy).toHaveBeenCalledTimes(1);
    expect(second.dataUrl).toMatch(/^data:image\/png;base64,/);
  });
});
