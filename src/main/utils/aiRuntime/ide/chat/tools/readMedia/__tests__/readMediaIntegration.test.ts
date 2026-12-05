/**
 * readMediaIntegration 测试 — 媒体目标编排、临时文档与安全拒绝。
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { Document, Packer, Paragraph } from 'docx';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';

import { isPathAllowedRead } from '../../../workspaceToolsCore';
import {
  cleanupWorkspaceTempDocuments,
  readMediaTarget,
  type MediaReadOutput,
} from '../readMediaIntegration';
import { resolvePdfRendererRuntime } from '../pdfPageImageService';
import { buildAsarFixture } from './helpers/archiveFixtures';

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

/** 断言媒体结果为文本并返回文本 */
function expectText(output: MediaReadOutput | null, marker = ''): string {
  expect(typeof output).toBe('string');
  if (typeof output !== 'string') {
    throw new Error(`期望文本媒体结果${marker}`);
  }
  return output;
}


/** 生成测试用 DOCX */
async function createDocx(): Promise<void> {
  const document = new Document({
    sections: [{ children: [new Paragraph('Office read body')] }],
  });
  await writeFile(join(workspaceRoot, 'report.docx'), await Packer.toBuffer(document));
}

/** 生成测试用 zip */
async function createZip(largeText = 'hello world'): Promise<void> {
  const zip = new JSZip();
  zip.file('hello.txt', largeText);
  zip.file('bin.dat', Buffer.from([0, 1, 2, 3]));
  zip.file('../evil.txt', 'evil');
  zip.file('data.json', '{"name":"demo","items":[1,2]}');
  await writeFile(join(workspaceRoot, 'bundle.zip'), await zip.generateAsync({ type: 'nodebuffer' }));
}

describe('readMediaTarget', () => {
  it('抽取 Office 文档文本', async () => {
    await createDocx();
    const text = await readMediaTarget({ workspaceRoot, targetPath: 'report.docx' });
    const delivered = expectText(text, '（Office 文档）');
    expect(delivered).toContain('Office document: report.docx (docx)');
    expect(delivered).toContain('Office read body');
  });

  it('非媒体目标返回 null', async () => {
    await expect(
      readMediaTarget({ workspaceRoot, targetPath: 'notes.txt' }),
    ).resolves.toBeNull();
  });

  // PDF.js 为 ESM 构建，Jest 默认 CJS 运行时无法加载 import.meta；开启实验 VM 模块时执行真实抽取
  const pdfTextTest =
    process.env.NODE_OPTIONS?.includes('--experimental-vm-modules') ? it : it.skip;
  pdfTextTest('抽取 PDF 文本并输出 Markdown', async () => {
    await createPdf();
    const text = await readMediaTarget({ workspaceRoot, targetPath: 'sample.pdf' });
    const delivered = expectText(text, '（PDF Markdown）');
    expect(delivered).toContain('Media Read PDF');
    // info 默认 Markdown 输出带页标记，证明走的是 Markdown 渲染路径
    expect(delivered).toContain('<!-- page 1 -->');
  });

  it('渲染 PDF 指定页为图片内容', async () => {
    await createPdf();
    const output = await readMediaTarget({ workspaceRoot, targetPath: 'sample.pdf:page-1' });
    const renderer = resolvePdfRendererRuntime();
    if (!renderer.available) {
      expect(expectText(output, '（渲染器缺失）')).toContain('error pdf_renderer_unavailable');
      return;
    }
    expect(output).not.toBeNull();
    if (!output || typeof output === 'string') {
      throw new Error('PDF 页图应返回多模态内容');
    }
    const fileData = output.value.find((block) => block.type === 'file-data');
    expect(fileData?.mediaType).toBe('image/png');
    expect((fileData?.data ?? '').length).toBeGreaterThan(100);
    const textBlock = output.value.find((block) => block.type === 'text');
    expect(textBlock?.text ?? '').toContain('sample.pdf:page-1');
    expect(output.mediaPath).toBe(resolve(workspaceRoot, 'sample.pdf'));
    expect(output.displayTargets).toEqual(['sample.pdf:page-1']);
  });

  it('PDF 缺失时返回明确错误', async () => {
    const text = await readMediaTarget({ workspaceRoot, targetPath: 'missing.pdf:page-1' });
    expect(expectText(text)).toContain('error pdf_file_not_found');
  });

  it('非法页号交回原读取管道', async () => {
    await createPdf();
    const output = await readMediaTarget({ workspaceRoot, targetPath: 'sample.pdf:page-2001' });
    expect(output).toBeNull();
  });

  it('缺页在真实 PDF 上返回缺页错误', async () => {
    await createPdf();
    const renderer = resolvePdfRendererRuntime();
    if (!renderer.available) {
      return;
    }
    const output = await readMediaTarget({ workspaceRoot, targetPath: 'sample.pdf:page-2' });
    expect(expectText(output)).toContain('error pdf_page_not_found');
  });

  it('损坏 PDF 返回损坏或渲染失败错误', async () => {
    await writeFile(join(workspaceRoot, 'broken.pdf'), Buffer.from('not a pdf at all'));
    const renderer = resolvePdfRendererRuntime();
    if (!renderer.available) {
      return;
    }
    const output = await readMediaTarget({ workspaceRoot, targetPath: 'broken.pdf:page-1' });
    const text = expectText(output);
    expect(text).toMatch(/error pdf_(corrupt|page_render_failed)/);
  });

  it('列出归档成员并读取单成员', async () => {
    await createZip();
    const list = await readMediaTarget({ workspaceRoot, targetPath: 'bundle.zip' });
    expect(expectText(list)).toContain('hello.txt');
    const member = await readMediaTarget({ workspaceRoot, targetPath: 'bundle.zip:hello.txt' });
    expect(expectText(member)).toContain('hello world');
  });

  it('二进制成员给出显式提示', async () => {
    await createZip();
    const text = await readMediaTarget({ workspaceRoot, targetPath: 'bundle.zip:bin.dat' });
    expect(expectText(text)).toContain('[binary member]');
  });

  it('拒绝穿越成员路径', async () => {
    await createZip();
    const text = await readMediaTarget({ workspaceRoot, targetPath: 'bundle.zip:../evil.txt' });
    expect(expectText(text)).toContain('error unsafe_member');
  });

  it('归档成员支持 JSON 查询选择器', async () => {
    await createZip();
    const text = await readMediaTarget({
      workspaceRoot,
      targetPath: 'bundle.zip:data.json?q=.name',
    });
    expect(expectText(text)).toContain('[bundle.zip:data.json?q=.name]');
    expect(expectText(text)).toContain('demo');
  });

  it('asar 成员可列出并读取', async () => {
    await writeFile(
      join(workspaceRoot, 'app.asar'),
      buildAsarFixture([{ name: 'package.json', content: Buffer.from('{"main":"index.js"}') }]),
    );
    const list = await readMediaTarget({ workspaceRoot, targetPath: 'app.asar' });
    expect(expectText(list)).toContain('package.json');
    const member = await readMediaTarget({ workspaceRoot, targetPath: 'app.asar:package.json' });
    expect(expectText(member)).toContain('index.js');
  });

  it('超大结果按返回的 Path 经 read 白名单可回读全文', async () => {
    const payload = 'x'.repeat(5000);
    await createZip(payload);
    const text = await readMediaTarget({
      workspaceRoot,
      targetPath: 'bundle.zip:hello.txt',
      maxOutputChars: 1000,
    });
    const delivered = expectText(text, '（超大归档成员）');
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


