/**
 * 会话片段文件库单测（定位、过期与索引失败恢复）
 *
 * @jest-environment node
 */

import { mkdtemp, readFile, rm, writeFile, unlink } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { createClipPayload } from '../docs/sessionClipCore';
import {
  locateSessionClip,
  readSessionClip,
  sweepSessionClips,
  writeSessionClip,
} from '../docs/sessionClipStoreService';

/** 临时目录 */
const created: string[] = [];

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-session-clip-'));
  created.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(created.map((dir) => rm(dir, { recursive: true, force: true })));
});

/** 构造片段 */
function makePayload(now = 1000, ttlMs = 60_000) {
  return createClipPayload([{ role: 'user', content: '片段正文' }], { now, ttlMs });
}

describe('writeSessionClip / locateSessionClip', () => {
  it('落盘后可按编号定位并读回正文', async () => {
    const dir = await makeTempDir();
    const payload = makePayload();
    const written = await writeSessionClip({ dir, payload, text: '片段正文' });

    expect(written.indexUpdated).toBe(true);
    expect(await locateSessionClip({ dir, id: payload.id })).toBe(written.filePath);
    const read = await readSessionClip({ dir, id: payload.id, now: 2000 });
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.text).toContain('片段正文');
      expect(read.payload.id).toBe(payload.id);
    }
  });

  it('索引缺失时按文件名前缀恢复定位', async () => {
    const dir = await makeTempDir();
    const payload = makePayload();
    const written = await writeSessionClip({ dir, payload, text: '片段正文' });
    await unlink(path.join(dir, 'index.json'));

    expect(await locateSessionClip({ dir, id: payload.id })).toBe(written.filePath);
    const read = await readSessionClip({ dir, id: payload.id, now: 2000 });
    expect(read.ok).toBe(true);
  });

  it('过期片段不可读并在清理时移除', async () => {
    const dir = await makeTempDir();
    const payload = makePayload(1000, 1000);
    await writeSessionClip({ dir, payload, text: '片段正文' });

    const read = await readSessionClip({ dir, id: payload.id, now: 5000 });
    expect(read.ok).toBe(false);
    if (!read.ok) {
      expect(read.kind).toBe('expired');
    }
    expect(await sweepSessionClips({ dir, now: 5000 })).toBe(1);
    expect(await locateSessionClip({ dir, id: payload.id })).toBeNull();
  });

  it('索引损坏不阻断按文件名定位', async () => {
    const dir = await makeTempDir();
    const payload = makePayload();
    const written = await writeSessionClip({ dir, payload, text: '片段正文' });
    await writeFile(path.join(dir, 'index.json'), '{broken', 'utf8');

    expect(await locateSessionClip({ dir, id: payload.id })).toBe(written.filePath);
  });

  it('片段文件内容包含来源定位头部', async () => {
    const dir = await makeTempDir();
    const payload = makePayload();
    const written = await writeSessionClip({ dir, payload, text: '片段正文' });
    const content = await readFile(written.filePath, 'utf8');

    expect(content).toContain(payload.id);
    expect(content).toContain('片段正文');
  });
});
