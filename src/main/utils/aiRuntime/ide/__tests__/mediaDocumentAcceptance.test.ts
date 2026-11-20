/**
 * 六期 WS-MD 媒体/文档验收（真实 PDF、Office、图片、归档与导出）
 *
 * @jest-environment node
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { PDFDocument, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';

import { extractOfficeDocument } from '../docs/officeDocService';
import {
  buildSessionDocx,
  buildSessionPptx,
  buildSessionXlsx,
} from '../docs/sessionDocExportCore';
import { buildSessionHtml } from '../docs/htmlBuildCore';
import { verifySessionHtml } from '../docs/htmlVerifyCore';
import { buildSessionEpub } from '../docs/epubBuildCore';
import { readEpubPackage, readEpubText } from '../docs/epubReadbackCore';
import { createClipPayload } from '../docs/sessionClipCore';
import { readSessionClip, writeSessionClip } from '../docs/sessionClipStoreService';
import { sniffImageHeader } from '../chat/imageFormatCore';
import { preprocessImageForSend } from '../chat/imagePreprocessCore';
import { parseMediaReadTarget } from '../chat/tools/readMedia/mediaReadTargetCore';
import { readArchiveMember } from '../chat/tools/readMedia/archiveReadService';
import { extractPdfText } from '../chat/tools/readMedia/pdfTextService';
import { renderPdfPageImage } from '../chat/tools/readMedia/pdfPageImageService';
import { resolvePdfRendererRuntime } from '../chat/tools/readMedia/pdfRendererRuntime';
import { buildStoredZip } from '../docs/zipStoreCore';

jest.setTimeout(60_000);

/** 临时目录 */
const created: string[] = [];

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-md7-'));
  created.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(created.map((dir) => rm(dir, { recursive: true, force: true })));
});

/** 生成真实 PDF */
async function createPdf(dir: string): Promise<string> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([420, 260]);
  page.drawText('MD7 PDF acceptance', { x: 40, y: 150, size: 20, font });
  const filePath = path.join(dir, 'sample.pdf');
  await writeFile(filePath, await document.save());
  return filePath;
}

describe('MD7 PDF 验收', () => {
  it('真实 PDF 可识别、抽取文本并按页渲染', async () => {
    const dir = await makeTempDir();
    const filePath = await createPdf(dir);

    expect(parseMediaReadTarget(filePath)).toEqual({ kind: 'pdf', filePath });
    const text = await extractPdfText({ filePath });
    expect(text.ok).toBe(true);
    if (text.ok) {
      expect(text.value.text).toContain('MD7 PDF acceptance');
    }

    const image = await renderPdfPageImage({ filePath, page: 1, maxBytes: 5 * 1024 * 1024 });
    if (resolvePdfRendererRuntime().available) {
      expect(image.ok).toBe(true);
      if (image.ok) {
        expect(image.png.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      }
    } else {
      expect(image.ok).toBe(false);
      if (!image.ok) {
        expect(image.kind).toBe('renderer-missing');
      }
    }
  });
});

describe('MD7 Office 验收', () => {
  it('导出的 DOCX/XLSX/PPTX 可被真实解析', async () => {
    const dir = await makeTempDir();
    const messages = [
      { role: 'user', content: 'Office 文档正文' },
      { role: 'assistant', content: '表格与幻灯片内容' },
    ];
    const files = [
      { name: 'session.docx', buffer: buildSessionDocx(messages, '文档验收') },
      { name: 'session.xlsx', buffer: buildSessionXlsx(messages, '文档验收') },
      { name: 'session.pptx', buffer: buildSessionPptx(messages, '文档验收') },
    ];
    for (const file of files) {
      const filePath = path.join(dir, file.name);
      await writeFile(filePath, file.buffer);
      expect(parseMediaReadTarget(filePath)?.kind).toBe('office');
      const parsed = await extractOfficeDocument({ filePath });
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.value.markdown).toContain('Office 文档正文');
      }
    }
  });
});

describe('MD7 图片验收', () => {
  it('无正确扩展名的真实 PNG 按文件头识别并缩放', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'image.bin');
    await writeFile(
      filePath,
      await sharp({
        create: { width: 1200, height: 800, channels: 3, background: { r: 10, g: 90, b: 180 } },
      })
        .png()
        .toBuffer(),
    );
    const bytes = await readFile(filePath);
    const sniffed = sniffImageHeader(bytes.subarray(0, 1024));
    expect(sniffed?.mimeType).toBe('image/png');

    const processed = await preprocessImageForSend(bytes);
    expect(processed.ok).toBe(true);
    if (processed.ok) {
      expect(processed.width).toBe(1200);
      expect(processed.height).toBe(800);
    }
  });
});

describe('MD7 归档验收', () => {
  it('真实 ZIP 可按成员选择器读取', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'bundle.zip');
    await writeFile(
      filePath,
      buildStoredZip([
        { path: 'docs/readme.txt', content: '归档成员正文' },
        { path: 'data.json', content: '{"ok":true}' },
      ]),
    );
    const target = parseMediaReadTarget(`${filePath}:docs/readme.txt`);
    expect(target).toEqual({
      kind: 'archive-member',
      filePath,
      format: 'zip',
      member: 'docs/readme.txt',
    });
    const member = await readArchiveMember({
      filePath,
      format: 'zip',
      memberName: 'docs/readme.txt',
    });
    expect(member.ok).toBe(true);
    if (member.ok) {
      expect(member.value.buffer.toString('utf8')).toBe('归档成员正文');
    }
  });
});

describe('MD7 导出与会话片段验收', () => {
  it('HTML/EPUB 可回读，片段可定位读回', async () => {
    const dir = await makeTempDir();
    const messages = [
      { role: 'user', content: '导出验收正文' },
      { role: 'assistant', content: '导出验收回答' },
    ];
    const html = buildSessionHtml(messages, '导出验收');
    expect(verifySessionHtml(html).ok).toBe(true);

    const epub = buildSessionEpub(messages, '导出验收');
    expect(readEpubPackage(epub).ok).toBe(true);
    expect(readEpubText(epub)).toContain('导出验收正文');

    const payload = createClipPayload(messages, { now: 1000, title: '片段验收' });
    const written = await writeSessionClip({ dir, payload, text: payload.text });
    const read = await readSessionClip({ dir, id: payload.id, now: 2000 });
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.filePath).toBe(written.filePath);
      expect(read.text).toContain('导出验收正文');
    }
  });
});
