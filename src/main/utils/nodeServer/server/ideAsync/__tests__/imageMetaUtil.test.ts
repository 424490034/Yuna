// info imageMetaUtil 单测：sharp 探测宽高/sha256、扩展名判定与非图片拒绝
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {
  imageMimeFromExt,
  isImagePath,
  probeImageMeta,
  probeImageMetaFromPath,
} from '../imageMetaUtil';

/** 临时目录快捷获取（GIF 磁盘链路用） */
function getTmpDir(): string {
  return os.tmpdir();
}

/** 构造一个最小 PNG Buffer（sharp 真实生成 2x1 红/蓝像素图，保证宽高解析真实链路） */
async function buildTinyPng(): Promise<Buffer> {
  return sharp({
    create: {
      width: 2,
      height: 1,
      channels: 3,
      background: { r: 255, g: 0, b: 0 },
    },
  })
    .png()
    .toBuffer();
}

/** 手工校验 PNG IHDR 宽高（偏移 16-24 大端 uint32×2），验证探测值与文件头一致 */
function readPngIhdrSize(buf: Buffer): { width: number; height: number } {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('imageMimeFromExt / isImagePath', () => {
  it('常见图片扩展名映射 MIME', () => {
    expect(imageMimeFromExt('png')).toBe('image/png');
    expect(imageMimeFromExt('.JPG')).toBe('image/jpeg');
    expect(imageMimeFromExt('jpeg')).toBe('image/jpeg');
    expect(imageMimeFromExt('webp')).toBe('image/webp');
    expect(imageMimeFromExt('gif')).toBe('image/gif');
  });

  it('非图片扩展名返回 null / false', () => {
    expect(imageMimeFromExt('txt')).toBeNull();
    expect(imageMimeFromExt('')).toBeNull();
    expect(isImagePath('a/b/c.png')).toBe(true);
    expect(isImagePath('a/b/c.txt')).toBe(false);
    expect(isImagePath('noext')).toBe(false);
  });
});

describe('probeImageMeta', () => {
  it('PNG Buffer 探测宽高与 sha256、mime、sizeBytes', async () => {
    const buf = await buildTinyPng();
    const meta = await probeImageMeta(buf, 'attachments/x.png');
    expect(meta).not.toBeNull();
    const { width, height } = readPngIhdrSize(buf);
    expect(meta?.width).toBe(width);
    expect(meta?.height).toBe(height);
    expect(meta?.mimeType).toBe('image/png');
    expect(meta?.sizeBytes).toBe(buf.length);
    expect(meta?.sha256).toBe(createHash('sha256').update(buf).digest('hex'));
  });

  it('非图片扩展名直接返回 null（不触发 sharp 解析）', async () => {
    const buf = await buildTinyPng();
    const meta = await probeImageMeta(buf, 'doc.txt');
    expect(meta).toBeNull();
  });

  it('非法图片内容（损坏 PNG）返回 null 而非抛错', async () => {
    const buf = Buffer.from('not-an-image-content');
    const meta = await probeImageMeta(buf, 'broken.png');
    expect(meta).toBeNull();
  });
});

describe('probeImageMetaFromPath', () => {
  it('读取磁盘图片并探测元数据（GIF 魔数文件头真实解析）', async () => {
    // info sharp 生成 3x2 GIF 写入临时文件，走 probeImageMetaFromPath 完整链路
    const gifBuf = await sharp({
      create: { width: 3, height: 2, channels: 3, background: { r: 0, g: 255, b: 0 } },
    })
      .gif()
      .toBuffer();
    // info 校验 GIF 头 6 字节 + 小端宽高（偏移 6-10），确认测试素材合法
    expect(gifBuf.subarray(0, 6).toString('ascii')).toBe('GIF89a');
    expect(gifBuf.readUInt16LE(6)).toBe(3);
    expect(gifBuf.readUInt16LE(8)).toBe(2);
    const filePath = path.join(
      getTmpDir(),
      `imgmeta-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.gif`
    );
    await fs.writeFile(filePath, gifBuf);
    try {
      const meta = await probeImageMetaFromPath(filePath, 'attachments/emoji.gif');
      expect(meta).not.toBeNull();
      expect(meta?.width).toBe(3);
      expect(meta?.height).toBe(2);
      expect(meta?.mimeType).toBe('image/gif');
      expect(meta?.sha256).toBe(createHash('sha256').update(gifBuf).digest('hex'));
    } finally {
      await fs.rm(filePath, { force: true });
    }
  });

  it('文件读取失败返回 null 而非抛错', async () => {
    const meta = await probeImageMetaFromPath(
      path.join(getTmpDir(), `missing-${Date.now()}.png`),
      'x.png'
    );
    expect(meta).toBeNull();
  });
});
