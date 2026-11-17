/**
 * readMediaIntegration 测试 — 媒体目标编排、临时文档与安全拒绝。
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';

import { isPathAllowedRead } from '../../../workspaceToolsCore';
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

  it('超大结果按返回的 Path 经 read 白名单可回读全文', async () => {
    const payload = 'x'.repeat(5000);
    await createZip(payload);
    const text = await readMediaTarget({
      workspaceRoot,
      targetPath: 'bundle.zip:hello.txt',
      maxOutputChars: 1000,
    });
    expect(text).not.toBeNull();
    const delivered = text ?? '';
    // info 取交付文本中的相对路径，与实际 read 工具一致地按工作区根解析
    const match = /\nPath: (\S+)/.exec(delivered);
    expect(match).not.toBeNull();
    const absPath = resolve(workspaceRoot, match?.[1] ?? '');
    // info 走真实 read 白名单判定：工作区相对路径必须放行
    expect(isPathAllowedRead(absPath, workspaceRoot)).toBe(true);
    const content = await readFile(absPath, 'utf8');
    // info 回读内容与本次完整渲染结果一致（预览为全文前缀）
    expect(content).toContain(payload);
    expect(content.startsWith(delivered.slice(0, 1000))).toBe(true);
    // info 不再回传无法解析的 local:// 引用
    expect(delivered).not.toContain('local://media-docs/');
    const cleanup = await cleanupWorkspaceTempDocuments(workspaceRoot);
    expect(cleanup.scanned).toBeGreaterThan(0);
  });
});
