/**
 * Markit 文件管线测试：成功写出、原子替换、大小上限与工作区路径逃逸。
 */

/** 将 marked 解析到真实发布文件（Jest 默认无法直接加载 ESM） */
jest.mock('marked', () => {
  const { loadMarkedModule } = jest.requireActual('./helpers/loadMarkedModule') as {
    loadMarkedModule: () => typeof import('marked');
  };
  return loadMarkedModule();
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { renderMarkitFile } from '../markitFileCore';

/** 临时工作区 */
let workspaceDir = '';

beforeEach(() => {
  workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'markit-file-'));
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(workspaceDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 写入工作区内文件 */
function writeWorkspaceFile(relativePath: string, content: string): string {
  const filePath = path.join(workspaceDir, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

describe('markitFileCore 成功管线', () => {
  it('读取 Markdown 并原子写出 HTML', () => {
    const inputPath = writeWorkspaceFile('docs/readme.md', '# 标题\n\n正文内容');
    const renameSpy = jest.spyOn(fs, 'renameSync');
    const result = renderMarkitFile({ workspaceDir, inputPath: 'docs/readme.md', outputPath: 'out/readme.html' });
    const html = fs.readFileSync(result.outputPath ?? '', 'utf8');
    expect(result.ok).toBe(true);
    expect(result.code).toBe('ok');
    expect(result.inputPath).toBe(inputPath);
    expect(result.outputPath).toBe(path.join(workspaceDir, 'out/readme.html'));
    expect(html).toContain('<h1>标题</h1>');
    expect(html).toContain('正文内容');
    expect(result.inputBytes).toBeGreaterThan(0);
    expect(result.outputBytes).toBe(Buffer.byteLength(html, 'utf8'));
    expect(renameSpy).toHaveBeenCalled();
    renameSpy.mockRestore();
  });

  it('重新渲染时替换旧输出且不残留临时文件', () => {
    writeWorkspaceFile('doc.md', '# 新标题');
    writeWorkspaceFile('doc.html', '旧内容');
    const result = renderMarkitFile({ workspaceDir, inputPath: 'doc.md', outputPath: 'doc.html' });
    expect(result.ok).toBe(true);
    const html = fs.readFileSync(path.join(workspaceDir, 'doc.html'), 'utf8');
    expect(html).toContain('新标题');
    expect(html).not.toContain('旧内容');
    expect(fs.readdirSync(workspaceDir).filter((name) => name.endsWith('.tmp'))).toHaveLength(0);
  });

  it('剥离原始 HTML 时保留纯文本', () => {
    writeWorkspaceFile('raw.md', '<div>保留文字</div>');
    const result = renderMarkitFile({
      workspaceDir,
      inputPath: 'raw.md',
      outputPath: 'raw.html',
      rawHtmlMode: 'strip',
    });
    expect(result.ok).toBe(true);
    const html = fs.readFileSync(result.outputPath ?? '', 'utf8');
    expect(html).not.toContain('<div>');
    expect(html).toContain('保留文字');
  });

  it('去除输入文件 BOM', () => {
    writeWorkspaceFile('bom.md', '\uFEFF# 带 BOM');
    const result = renderMarkitFile({ workspaceDir, inputPath: 'bom.md', outputPath: 'bom.html' });
    expect(result.ok).toBe(true);
    expect(fs.readFileSync(result.outputPath ?? '', 'utf8')).toContain('<h1>带 BOM</h1>');
  });
});

describe('markitFileCore 错误与上限', () => {
  it('输入缺失时返回明确错误且不写输出', () => {
    const result = renderMarkitFile({ workspaceDir, inputPath: 'missing.md', outputPath: 'out.html' });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('input_missing');
    expect(fs.existsSync(path.join(workspaceDir, 'out.html'))).toBe(false);
  });

  it('输入超过上限时拒绝读取与写出', () => {
    writeWorkspaceFile('big.md', '# 超过上限的标题');
    const result = renderMarkitFile({
      workspaceDir,
      inputPath: 'big.md',
      outputPath: 'big.html',
      maxInputBytes: 8,
    });
    expect(result.code).toBe('input_too_large');
    expect(fs.existsSync(path.join(workspaceDir, 'big.html'))).toBe(false);
  });

  it('输出超过上限时拒绝写出', () => {
    writeWorkspaceFile('large.md', `# 标题\n\n${'内容'.repeat(100)}`);
    const result = renderMarkitFile({
      workspaceDir,
      inputPath: 'large.md',
      outputPath: 'large.html',
      maxOutputBytes: 16,
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('output_too_large');
    expect(result.truncated).toBe(true);
    expect(fs.existsSync(path.join(workspaceDir, 'large.html'))).toBe(false);
  });

  it('输入与输出路径相同时拒绝', () => {
    writeWorkspaceFile('same.md', '# 标题');
    const result = renderMarkitFile({ workspaceDir, inputPath: 'same.md', outputPath: 'same.md' });
    expect(result.code).toBe('invalid_path');
  });

  it('输入路径逃逸工作区时拒绝', () => {
    const outside = path.join(os.tmpdir(), `markit-outside-${process.pid}.md`);
    fs.writeFileSync(outside, '# 外部', 'utf8');
    const result = renderMarkitFile({ workspaceDir, inputPath: outside, outputPath: 'out.html' });
    expect(result.code).toBe('path_escape');
    fs.rmSync(outside, { force: true });
  });

  it('输出路径逃逸工作区时不产生外部文件', () => {
    writeWorkspaceFile('safe.md', '# 标题');
    const outside = path.join(os.tmpdir(), `markit-out-${process.pid}.html`);
    const result = renderMarkitFile({ workspaceDir, inputPath: 'safe.md', outputPath: outside });
    expect(result.code).toBe('path_escape');
    expect(fs.existsSync(outside)).toBe(false);
  });

  it('相对路径向上逃逸时拒绝', () => {
    writeWorkspaceFile('safe.md', '# 标题');
    const result = renderMarkitFile({ workspaceDir, inputPath: '../outside.md', outputPath: 'out.html' });
    expect(result.code).toBe('path_escape');
  });
});
