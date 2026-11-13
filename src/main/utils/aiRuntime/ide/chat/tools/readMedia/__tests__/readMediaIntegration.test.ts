/**
 * readMediaIntegration 测试 — 媒体目标编排、临时文档与安全拒绝。
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';

import {
  cleanupWorkspaceTempDocuments,
  readMediaTarget,
} from '../readMediaIntegration';

jest.setTimeout(30_000);

/** 临时工作区 */
let workspaceRoot = '';

beforeEach(async () => {
  workspaceRoot = await mkdtemp(join(tmpdir(), 'yuna-media-'));
});

afterEach(async () => {
  await rm(workspaceRoot, { recursive: true, force: true });
});

/** 生成测试用 PDF */
async function createPdf(): Promise<void> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([300, 200]);
  page.drawText('Media Read PDF', { x: 20, y: 100, size: 20, font });
  await writeFile(join(workspaceRoot, 'sample.pdf'), await document.save());
}

/** 生成测试用 zip */
async function createZip(largeText = 'hello world'): Promise<void> {
  const zip = new JSZip();
  zip.file('hello.txt', largeText);
  zip.file('bin.dat', Buffer.from([0, 1, 2, 3]));
  zip.file('../evil.txt', 'evil');
  await writeFile(join(workspaceRoot, 'bundle.zip'), await zip.generateAsync({ type: 'nodebuffer' }));
}

describe('readMediaTarget', () => {
  it('非媒体目标返回 null', async () => {
    await expect(
      readMediaTarget({ workspaceRoot, targetPath: 'notes.txt' }),
    ).resolves.toBeNull();
  });

  it('抽取 PDF 文本', async () => {
    await createPdf();
    const text = await readMediaTarget({ workspaceRoot, targetPath: 'sample.pdf' });
    expect(text).toContain('Media Read PDF');
  });

  it('列出归档成员并读取单成员', async () => {
    await createZip();
    const list = await readMediaTarget({ workspaceRoot, targetPath: 'bundle.zip' });
    expect(list).toContain('hello.txt');
    const member = await readMediaTarget({ workspaceRoot, targetPath: 'bundle.zip:hello.txt' });
    expect(member).toContain('hello world');
  });

  it('二进制成员给出显式提示', async () => {
    await createZip();
    const text = await readMediaTarget({ workspaceRoot, targetPath: 'bundle.zip:bin.dat' });
    expect(text).toContain('[binary member]');
  });

  it('拒绝穿越成员路径', async () => {
    await createZip();
    const text = await readMediaTarget({ workspaceRoot, targetPath: 'bundle.zip:../evil.txt' });
    expect(text).toContain('error unsafe_member');
  });

  it('超大结果写入临时文档并返回 local:// 引用', async () => {
    await createZip('x'.repeat(5000));
    const text = await readMediaTarget({
      workspaceRoot,
      targetPath: 'bundle.zip:hello.txt',
      maxOutputChars: 1000,
    });
    expect(text).toContain('local://media-docs/');
    const cleanup = await cleanupWorkspaceTempDocuments(workspaceRoot);
    expect(cleanup.scanned).toBeGreaterThan(0);
  });
});
