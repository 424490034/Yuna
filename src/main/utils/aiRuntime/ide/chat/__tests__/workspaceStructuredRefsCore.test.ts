/**
 * workspaceContextCore 结构化 parts 引用展开测试：
 * - 主项目 file_ref 以相对路径 label 注入内容
 * - 参考项目 file_ref 以绝对路径 label 注入内容
 * - 参考项目目录引用注入目录提示（绝对路径 label + 文件计数）
 * - 越界 rootKey 安全跳过
 * - 末条 user 无 parts 时回退文本 @ 扫描；有 parts 时走结构化且不重复注入
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  buildStructuredWorkspaceFolders,
  cloneMessagesWithExpandedLastUser,
  expandStructuredUserRefsWithWorkspaceFiles,
  normalizeStructuredRootKey,
} from '../workspaceContextCore';

/** 归一化展示路径（与 label 生成相同：反斜杠转正斜杠 + 去尾部分隔符） */
const toFwd = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '');

describe('expandStructuredUserRefsWithWorkspaceFiles', () => {
  let mainRoot = '';
  let refRoot = '';
  let outsideRoot = '';

  beforeAll(() => {
    mainRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-struct-main-'));
    fs.mkdirSync(path.join(mainRoot, 'src'), { recursive: true });
    fs.writeFileSync(path.join(mainRoot, 'src', 'a.ts'), 'export const a = 1;\n');
    refRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-struct-ref-'));
    fs.mkdirSync(path.join(refRoot, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(refRoot, 'lib', 'b.ts'), 'export const b = 2;\n');
    outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-struct-out-'));
    fs.writeFileSync(path.join(outsideRoot, 'secret.ts'), 'export const secret = 3;\n');
  });

  afterAll(() => {
    fs.rmSync(mainRoot, { recursive: true, force: true });
    fs.rmSync(refRoot, { recursive: true, force: true });
    fs.rmSync(outsideRoot, { recursive: true, force: true });
  });

  it('主项目 file_ref 注入相对路径 label 的内容块', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @src/a.ts',
      [{ kind: 'file_ref', relPath: 'src/a.ts' }],
      folders,
    );
    expect(out).toContain('### 工作区文件: src/a.ts');
    expect(out).toContain('export const a = 1;');
  });

  it('参考项目 file_ref 注入绝对路径 label 的内容块', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @lib/b.ts',
      [{ kind: 'file_ref', relPath: 'lib/b.ts', rootKey: normalizeStructuredRootKey(refRoot) }],
      folders,
    );
    expect(out).toContain(`### 工作区文件: ${toFwd(refRoot)}/lib/b.ts`);
    expect(out).toContain('export const b = 2;');
  });

  it('参考项目目录引用注入绝对路径 label 的目录提示（含文件计数）', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '分析 @lib 目录',
      [{ kind: 'file_ref', relPath: 'lib', rootKey: normalizeStructuredRootKey(refRoot), isDir: true }],
      folders,
    );
    expect(out).toContain(`### 工作区目录: ${toFwd(refRoot)}/lib`);
    expect(out).toContain('包含 1 个文件');
    expect(out).not.toContain('```');
  });

  it('主项目根引用（relPath=「.」）注入根名 label 的目录提示', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '分析整个项目',
      [{ kind: 'file_ref', relPath: '.', isDir: true }],
      folders,
    );
    expect(out).toContain(`### 工作区目录: ${path.basename(mainRoot)}`);
    expect(out).toContain('包含 1 个文件');
    expect(out).not.toContain('```');
  });

  it('参考项目根引用（relPath=「.」+ rootKey）注入绝对路径 label 的目录提示', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '分析参考项目',
      [{ kind: 'file_ref', relPath: '.', isDir: true, rootKey: normalizeStructuredRootKey(refRoot) }],
      folders,
    );
    expect(out).toContain(`### 工作区目录: ${toFwd(refRoot)}`);
    expect(out).toContain('包含 1 个文件');
  });

  it('rootKey 指向非参考根时安全跳过，不注入任何块', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const text = '看看 @secret.ts';
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      text,
      [{ kind: 'file_ref', relPath: 'secret.ts', rootKey: normalizeStructuredRootKey(outsideRoot) }],
      folders,
    );
    expect(out).toBe(text);
  });
});

describe('跨根兜底（无 rootKey 的相对路径）', () => {
  let mainRoot = '';
  let refRoot = '';

  beforeAll(() => {
    mainRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-fb-main-'));
    fs.mkdirSync(path.join(mainRoot, 'src'), { recursive: true });
    fs.writeFileSync(path.join(mainRoot, 'src', 'a.ts'), 'export const a = 1;\n');
    // 仅主根存在（用于验证显式参考 rootKey 不做跨根回退）
    fs.writeFileSync(path.join(mainRoot, 'src', 'only-main.ts'), 'export const onlyMain = 7;\n');
    refRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-fb-ref-'));
    fs.mkdirSync(path.join(refRoot, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(refRoot, 'lib', 'b.ts'), 'export const b = 2;\n');
    // 参考根也放一份同名 src/a.ts（内容不同）：无 rootKey 时主根优先，不应被参考根覆盖
    fs.mkdirSync(path.join(refRoot, 'src'), { recursive: true });
    fs.writeFileSync(path.join(refRoot, 'src', 'a.ts'), 'export const aRef = 99;\n');
  });

  afterAll(() => {
    fs.rmSync(mainRoot, { recursive: true, force: true });
    fs.rmSync(refRoot, { recursive: true, force: true });
  });

  it('仅存在于参考根的文件：主根未命中时回退参考根并注入绝对路径 label', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @lib/b.ts',
      [{ kind: 'file_ref', relPath: 'lib/b.ts' }],
      folders,
    );
    expect(out).toContain(`### 工作区文件: ${toFwd(refRoot)}/lib/b.ts`);
    expect(out).toContain('export const b = 2;');
  });

  it('仅存在于参考根的目录：主根未命中时回退参考根并注入目录提示', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '分析 @lib 目录',
      [{ kind: 'file_ref', relPath: 'lib', isDir: true }],
      folders,
    );
    expect(out).toContain(`### 工作区目录: ${toFwd(refRoot)}/lib`);
    expect(out).toContain('包含 1 个文件');
  });

  it('主根已命中时主根优先，不因参考根同名文件改标签', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @src/a.ts',
      [{ kind: 'file_ref', relPath: 'src/a.ts' }],
      folders,
    );
    expect(out).toContain('### 工作区文件: src/a.ts');
    expect(out).toContain('export const a = 1;');
    expect(out).not.toContain('aRef');
    expect(out).not.toContain(`${toFwd(refRoot)}/src/a.ts`);
  });

  it('显式参考 rootKey 但参考根未命中时不跨根回退（安全跳过）', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const text = '看看 @src/only-main.ts';
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      text,
      [{ kind: 'file_ref', relPath: 'src/only-main.ts', rootKey: normalizeStructuredRootKey(refRoot) }],
      folders,
    );
    // 显式指向参考根：参考根无该文件，且不允许回退到主根 → 原样返回
    expect(out).toBe(text);
  });

  it('主根与参考根均未命中时原样返回', async () => {
    const folders = buildStructuredWorkspaceFolders(mainRoot, [refRoot]);
    const text = '看看 @nowhere/x.ts';
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      text,
      [{ kind: 'file_ref', relPath: 'nowhere/x.ts' }],
      folders,
    );
    expect(out).toBe(text);
  });
});

describe('cloneMessagesWithExpandedLastUser 结构化优先/文本回退', () => {
  let root = '';

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-struct-clone-'));
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;\n');
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('末条 user 无 parts 时回退文本 @ 扫描注入', async () => {
    const out = await cloneMessagesWithExpandedLastUser(
      [{ role: 'user', content: '看 @src/a.ts' }],
      root,
      ['src/a.ts'],
    );
    expect(out[0].content).toContain('### 工作区文件: src/a.ts');
    expect(out[0].content).toContain('export const a = 1;');
  });

  it('末条 user 带结构化 file_ref 时走结构化路径且仅注入一次', async () => {
    const out = await cloneMessagesWithExpandedLastUser(
      [
        {
          role: 'user',
          content: '@src/a.ts',
          parts: [{ kind: 'file_ref', relPath: 'src/a.ts' }],
        },
      ],
      root,
      ['src/a.ts'],
    );
    const occurrences = out[0].content.split('### 工作区文件: src/a.ts').length - 1;
    expect(occurrences).toBe(1);
    expect(out[0].content).toContain('export const a = 1;');
  });

  it('末条 user 带 parts 但无文件引用时不做文本回退（按契约仅结构化）', async () => {
    const out = await cloneMessagesWithExpandedLastUser(
      [
        {
          role: 'user',
          content: '看 @src/a.ts',
          parts: [{ kind: 'text', text: '看 @src/a.ts' }],
        },
      ],
      root,
      ['src/a.ts'],
    );
    expect(out[0].content).toBe('看 @src/a.ts');
  });
});

describe('file_ref 行范围快照按行裁剪注入', () => {
  let root = '';

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-linerange-'));
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    // 5 行内容 + 末尾换行（split('\n') 会产生 6 项，末项为空串）
    fs.writeFileSync(
      path.join(root, 'src', 'multi.ts'),
      ['line one', 'line two', 'line three', 'line four', 'line five'].join('\n') + '\n',
    );
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('带 startLine/endLine 时仅注入该行范围并标注行号后缀', async () => {
    const folders = buildStructuredWorkspaceFolders(root, []);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @src/multi.ts',
      [{ kind: 'file_ref', relPath: 'src/multi.ts', startLine: 2, endLine: 3 }],
      folders,
    );
    expect(out).toContain('### 工作区文件: src/multi.ts:2-3');
    expect(out).toContain('line two');
    expect(out).toContain('line three');
    expect(out).not.toContain('line one');
    expect(out).not.toContain('line four');
  });

  it('单行选区标注为 :N 且仅注入该行', async () => {
    const folders = buildStructuredWorkspaceFolders(root, []);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @src/multi.ts',
      [{ kind: 'file_ref', relPath: 'src/multi.ts', startLine: 4, endLine: 4 }],
      folders,
    );
    expect(out).toContain('### 工作区文件: src/multi.ts:4');
    expect(out).toContain('line four');
    expect(out).not.toContain('line three');
  });

  it('endLine 越界时裁剪到文件末行（有效行数不含末尾空行）', async () => {
    const folders = buildStructuredWorkspaceFolders(root, []);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @src/multi.ts',
      [{ kind: 'file_ref', relPath: 'src/multi.ts', startLine: 3, endLine: 999 }],
      folders,
    );
    expect(out).toContain('### 工作区文件: src/multi.ts:3-5');
    expect(out).toContain('line three');
    expect(out).toContain('line five');
  });

  it('startLine 越界（超出文件有效行数）时回落整文件注入', async () => {
    const folders = buildStructuredWorkspaceFolders(root, []);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @src/multi.ts',
      [{ kind: 'file_ref', relPath: 'src/multi.ts', startLine: 100, endLine: 120 }],
      folders,
    );
    expect(out).toContain('### 工作区文件: src/multi.ts\n');
    expect(out).toContain('line one');
    expect(out).toContain('line five');
  });

  it('非法行范围（仅 endLine / startLine 非数字）回落整文件注入', async () => {
    const folders = buildStructuredWorkspaceFolders(root, []);
    const missingStart = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @src/multi.ts',
      [{ kind: 'file_ref', relPath: 'src/multi.ts', endLine: 3 }],
      folders,
    );
    expect(missingStart).toContain('### 工作区文件: src/multi.ts\n');
    expect(missingStart).toContain('line one');

    const badStart = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @src/multi.ts',
      [{ kind: 'file_ref', relPath: 'src/multi.ts', startLine: 'abc', endLine: 3 }],
      folders,
    );
    expect(badStart).toContain('### 工作区文件: src/multi.ts\n');
    expect(badStart).toContain('line one');
  });

  it('同一文件的不同行范围各自注入（去重键含行范围）', async () => {
    const folders = buildStructuredWorkspaceFolders(root, []);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看',
      [
        { kind: 'file_ref', relPath: 'src/multi.ts', startLine: 1, endLine: 1 },
        { kind: 'file_ref', relPath: 'src/multi.ts', startLine: 3, endLine: 3 },
      ],
      folders,
    );
    expect(out).toContain('### 工作区文件: src/multi.ts:1');
    expect(out).toContain('### 工作区文件: src/multi.ts:3');
    expect(out).toContain('line one');
    expect(out).toContain('line three');
  });

  it('无行范围时保持整文件注入（label 无后缀，兼容旧格式）', async () => {
    const folders = buildStructuredWorkspaceFolders(root, []);
    const out = await expandStructuredUserRefsWithWorkspaceFiles(
      '看看 @src/multi.ts',
      [{ kind: 'file_ref', relPath: 'src/multi.ts' }],
      folders,
    );
    expect(out).toContain('### 工作区文件: src/multi.ts\n');
    expect(out).toContain('line one');
    expect(out).toContain('line five');
  });
});
