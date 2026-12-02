/**
 * 桌宠附件落盘：幂等复用、扩展名白名单、体积上限、目录穿越拒绝、删除。
 *
 * @jest-environment node
 */

// info electron 仅提供 userData 目录解析，用例内重设根目录
jest.mock('electron', () => ({ app: { getPath: jest.fn() } }));

import { app } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveImageAttachmentDataUrl } from '../../aiRuntime/core/imageAttachmentContract';
import {
  deletePetAttachment,
  getPetAttachmentDir,
  PET_ATTACHMENT_MAX_BYTES,
  resolvePetAttachment,
  savePetAttachment,
} from '../petAttachments';

/** 测试用 userData 根目录 */
let rootDir = '';

/** 计算期望 sha256 */
const sha256Of = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

/** 构造 PNG 魔数样式的简单字节 */
const pngBytes = (): Uint8Array => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

beforeAll(async () => {
  rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pet-attachments-'));
  (app.getPath as jest.Mock).mockReturnValue(rootDir);
});

afterAll(async () => {
  await fs.rm(rootDir, { recursive: true, force: true });
});

describe('petAttachments 落盘库', () => {
  test('传入 data 时按 sha256 前 16 位命名并落盘', async () => {
    const data = pngBytes();
    const result = await savePetAttachment({ data, ext: '.PNG' });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.attachmentId).toMatch(/^[a-z0-9]{16}\.png$/);
    expect(result.attachmentId.slice(0, 16)).toBe(sha256Of(data).slice(0, 16));
    expect(result.sha256).toBe(sha256Of(data));
    expect(result.size).toBe(data.byteLength);
    expect(result.relPath).toBe(`pet-attachments/${result.attachmentId}`);

    /** 落盘绝对路径与内容 */
    const absPath = await resolvePetAttachment(result.attachmentId);
    expect(absPath).toBe(path.join(getPetAttachmentDir(), result.attachmentId));
    const written = new Uint8Array(await fs.readFile(absPath as string));
    expect(written).toEqual(data);
  });

  test('同 sha256 重复保存复用既有文件（不重写）', async () => {
    const data = pngBytes();
    const first = await savePetAttachment({ data, ext: 'png' });
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    /** 回拨 mtime，若再次写入则改回当前时间 */
    const absPath = path.join(getPetAttachmentDir(), first.attachmentId);
    const oldTime = new Date('2020-01-01T00:00:00.000Z');
    await fs.utimes(absPath, oldTime, oldTime);
    const before = await fs.stat(absPath);

    const second = await savePetAttachment({ data, ext: 'png' });
    expect(second).toEqual(first);
    const after = await fs.stat(absPath);
    expect(after.mtimeMs).toBe(before.mtimeMs);
  });

  test('sourcePath 保存时按源文件扩展名落盘', async () => {
    const source = path.join(rootDir, `source-${Date.now()}.webp`);
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    await fs.writeFile(source, payload);

    const result = await savePetAttachment({ sourcePath: source });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.attachmentId.endsWith('.webp')).toBe(true);
    expect(result.sha256).toBe(sha256Of(payload));
    expect(await resolvePetAttachment(result.attachmentId)).not.toBeNull();
  });

  test('源文件缺失返回明确错误码', async () => {
    const result = await savePetAttachment({
      sourcePath: path.join(rootDir, 'missing.png'),
    });
    expect(result).toEqual({ ok: false, error: 'source-unavailable' });
  });

  test('非白名单扩展名拒绝', async () => {
    expect(await savePetAttachment({ data: pngBytes(), ext: 'exe' })).toEqual({
      ok: false,
      error: 'invalid-extension',
    });
    expect(await savePetAttachment({ data: pngBytes(), ext: '' })).toEqual({
      ok: false,
      error: 'invalid-extension',
    });
  });

  test('超过 10MB 上限拒绝', async () => {
    const oversized = new Uint8Array(PET_ATTACHMENT_MAX_BYTES + 1);
    expect(await savePetAttachment({ data: oversized, ext: 'png' })).toEqual({
      ok: false,
      error: 'too-large',
    });
  });

  test('目录穿越与非法 id 一律拒绝', async () => {
    expect(await resolvePetAttachment('../../etc/passwd')).toBeNull();
    expect(await resolvePetAttachment('a1b2c3d4e5f60718.png/../../x')).toBeNull();
    expect(await resolvePetAttachment('A1B2C3D4E5F60718.PNG')).toBeNull();
    expect(await resolvePetAttachment('short.png')).toBeNull();
    expect(await resolvePetAttachment('a1b2c3d4e5f60718')).toBeNull();
    /** 形状合法但文件不存在 */
    expect(await resolvePetAttachment('0000000000000000.png')).toBeNull();
  });

  test('删除已存在文件返回 true，重复删除返回 false', async () => {
    const saved = await savePetAttachment({ data: pngBytes(), ext: 'gif' });
    expect(saved.ok).toBe(true);
    if (!saved.ok) {
      return;
    }
    expect(await deletePetAttachment(saved.attachmentId)).toBe(true);
    expect(await resolvePetAttachment(saved.attachmentId)).toBeNull();
    expect(await deletePetAttachment(saved.attachmentId)).toBe(false);
    expect(await deletePetAttachment('../evil.png')).toBe(false);
  });

  test('图片契约按 pet-attachments/ 前缀路由可读回 dataUrl', async () => {
    const saved = await savePetAttachment({ data: pngBytes(), ext: 'png' });
    expect(saved.ok).toBe(true);
    if (!saved.ok) {
      return;
    }
    /** 契约路由解析（注册在本模块组装期完成） */
    const resolution = await resolveImageAttachmentDataUrl(saved.relPath, saved.sha256);
    expect(resolution.dataUrl?.startsWith('data:image/')).toBe(true);
    expect(resolution.stale).toBe(false);
  });

  test('指纹不符时标记 stale，未知前缀诚实返回空', async () => {
    const saved = await savePetAttachment({ data: pngBytes(), ext: 'png' });
    expect(saved.ok).toBe(true);
    if (!saved.ok) {
      return;
    }
    const mismatched = await resolveImageAttachmentDataUrl(saved.relPath, 'not-the-real-sha');
    expect(mismatched.stale).toBe(true);
    // info 非本前缀不承接（交由其他适配器或占用位兜底）
    const foreign = await resolveImageAttachmentDataUrl('.yuna/attachments/x.png');
    expect(foreign.dataUrl).toBeNull();
  });
});
