/**
 * 生成图片落盘与缩放验收（真实 PNG 解码）
 *
 * @jest-environment node
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import sharp from 'sharp';

import { persistGeneratedImage } from '../generatedImageStoreService';
import { sniffImageHeader } from '../imageFormatCore';
import { preprocessImageForSend } from '../imagePreprocessCore';

/** 临时目录 */
const created: string[] = [];

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-generated-acceptance-'));
  created.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(created.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('生成图片验收', () => {
  it('非扩展名声明下按文件头识别并保持 3:1 缩放', async () => {
    const dir = await makeTempDir();
    const source = await sharp({
      create: { width: 3000, height: 1000, channels: 3, background: { r: 20, g: 120, b: 200 } },
    })
      .png()
      .toBuffer();
    const persisted = await persistGeneratedImage({
      source: `data:image/jpeg;base64,${source.toString('base64')}`,
      dir,
      id: 'wide.jpg',
    });

    expect(persisted.ok).toBe(true);
    if (!persisted.ok) {
      return;
    }
    const bytes = await readFile(persisted.path);
    const sniffed = sniffImageHeader(bytes.subarray(0, 1024));
    expect(sniffed?.mimeType).toBe('image/png');
    expect(path.extname(persisted.path)).toBe('.png');

    const preprocessed = await preprocessImageForSend(bytes);
    expect(preprocessed.ok).toBe(true);
    if (!preprocessed.ok) {
      return;
    }
    expect(Math.max(preprocessed.width, preprocessed.height)).toBeLessThanOrEqual(2048);
    expect(preprocessed.width / preprocessed.height).toBeCloseTo(3, 1);
  });
});
