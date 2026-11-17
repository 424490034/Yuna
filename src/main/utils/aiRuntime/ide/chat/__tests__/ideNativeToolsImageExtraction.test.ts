/**
 * 原生 read 图像提取端到端测试（AG4）：
 * 文件头识别不依赖扩展名、HEIF 解码接线与缺失降级、PDF 页图多模态结果。
 */
import { describe, expect, it, jest } from '@jest/globals';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';
import { z } from 'zod';

import { decodeHeifStillToJpeg } from '../heifDecodeService';
import { buildIdeNativeToolEntries } from '../ideNativeTools';
import { IdeToolWorkerClient } from '../../../../ai/tools/ide/IdeToolWorkerClient';

jest.mock('../heifDecodeService', () => ({
  decodeHeifStillToJpeg: jest.fn(),
}));

/** content 结果形状 */
interface ContentShape {
  type: 'content';
  value: Array<{ type: string; text?: string; data?: string; mediaType?: string }>;
}

/** worker 桩：读类入口固定返回文本结果 */
class StubNativeWorkerClient extends IdeToolWorkerClient {
  private readonly result: unknown;

  constructor(result: unknown) {
    super();
    this.result = result;
  }

  override async call(): Promise<unknown> {
    return this.result;
  }

  override async describe(): Promise<{ description: string; parameters: unknown }> {
    return {
      description: 'read workspace file',
      parameters: z.object({ path: z.string() }),
    };
  }
}

/** 构建原生 read 工具 */
async function buildReadTool(root: string): Promise<Record<string, { execute: (input: { path: string }) => Promise<unknown> }>> {
  return buildIdeNativeToolEntries({
    workspaceRoot: root,
    threadId: 'native-read-extract-test',
    client: new StubNativeWorkerClient({ content: [{ type: 'text', text: 'plain-text' }] }),
    waitApproval: async () => true,
    emitApproval: () => undefined,
  }) as unknown as Record<string, { execute: (input: { path: string }) => Promise<unknown> }>;
}

/** 真实可解码的小 PNG（由 sharp 生成，供 HEIF 解码结果替身使用） */
jest.setTimeout(20000);

let MIN_PNG: Buffer;

/** 构造 HEIC ftyp 头 */
function heicHeader(): Buffer {
  const buffer = Buffer.alloc(16);
  buffer.writeUInt32BE(16, 0);
  buffer.write('ftyp', 4, 'ascii');
  buffer.write('heic', 8, 'ascii');
  buffer.writeUInt32BE(0, 12);
  return buffer;
}

/** 判定 content 结果 */
function isContent(result: unknown): result is ContentShape {
  return (
    typeof result === 'object' &&
    result !== null &&
    (result as { type?: string }).type === 'content' &&
    Array.isArray((result as { value?: unknown[] }).value)
  );
}

/** 读取测试图片块 */
function fileDataOf(result: unknown): { data: string; mediaType: string } {
  if (!isContent(result)) {
    throw new Error('应返回多模态 content');
  }
  const block = result.value.find((item) => item.type === 'file-data');
  return { data: block?.data ?? '', mediaType: block?.mediaType ?? '' };
}

/** 创建单页测试 PDF */
async function createPdf(root: string): Promise<void> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([200, 120]);
  page.drawText('AG4 PAGE', { x: 10, y: 50, size: 16, font });
  await fs.writeFile(path.join(root, 'sample.pdf'), await document.save());
}

describe('native read 图像提取', () => {
  let root = '';

  beforeAll(async () => {
    MIN_PNG = await sharp({
      create: { width: 8, height: 8, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } },
    })
      .png()
      .toBuffer();
  });

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'native-read-extract-'));
    jest.mocked(decodeHeifStillToJpeg).mockReset();
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('PNG 字节藏在 .txt 中仍按文件头内联', async () => {
    await fs.writeFile(path.join(root, 'photo.txt'), MIN_PNG);
    const readTool = (await buildReadTool(root)).read;
    const result = await readTool.execute({ path: 'photo.txt' });
    const fileData = fileDataOf(result);
    expect(fileData.mediaType).toBe('image/png');
    expect(fileData.data.length).toBeGreaterThan(0);
  });

  it('HEIC 藏在 .txt 中按文件头解码为图片内容', async () => {
    await fs.writeFile(path.join(root, 'camera.txt'), Buffer.concat([heicHeader(), Buffer.alloc(64, 7)]));
    jest.mocked(decodeHeifStillToJpeg).mockResolvedValue({ ok: true, jpeg: MIN_PNG, quality: 3 });
    const readTool = (await buildReadTool(root)).read;
    const result = await readTool.execute({ path: 'camera.txt' });
    const fileData = fileDataOf(result);
    expect(fileData.mediaType).toBe('image/png');
    const text = isContent(result)
      ? result.value.find((block) => block.type === 'text')?.text ?? ''
      : '';
    expect(text).toContain('image/heic');
    expect(jest.mocked(decodeHeifStillToJpeg)).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: path.join(root, 'camera.txt') }),
    );
  });

  it('ffmpeg 缺失时返回明确降级提示而非错误字节', async () => {
    await fs.writeFile(path.join(root, 'camera.heic'), Buffer.concat([heicHeader(), Buffer.alloc(64, 7)]));
    jest.mocked(decodeHeifStillToJpeg).mockResolvedValue({
      ok: false,
      kind: 'ffmpeg-missing',
      message: '未检测到 ffmpeg，请安装或转换为 PNG/JPEG。',
    });
    const readTool = (await buildReadTool(root)).read;
    const result = await readTool.execute({ path: 'camera.heic' });
    expect(typeof result).toBe('string');
    expect(String(result)).toContain('ffmpeg');
    expect(String(result)).toContain('转换');
    expect(isContent(result)).toBe(false);
  });

  it('PDF 字节藏在 .dat 中给出页图读取指引', async () => {
    await fs.writeFile(path.join(root, 'doc.dat'), Buffer.from('%PDF-1.7\n1 0 obj\n', 'ascii'));
    const readTool = (await buildReadTool(root)).read;
    const result = await readTool.execute({ path: 'doc.dat' });
    expect(typeof result).toBe('string');
    expect(String(result)).toContain('page-N');
  });

  it('PDF 页选择器经 read 返回单页图像内容', async () => {
    await createPdf(root);
    const readTool = (await buildReadTool(root)).read;
    const result = await readTool.execute({ path: 'sample.pdf:page-1' });
    if (typeof result === 'string') {
      // info 无渲染工具的环境退化为明确提示（不伪造图片）
      expect(result).toContain('error pdf_renderer_unavailable');
      return;
    }
    const fileData = fileDataOf(result);
    expect(fileData.mediaType).toBe('image/png');
    expect(fileData.data.length).toBeGreaterThan(100);
  });
});


