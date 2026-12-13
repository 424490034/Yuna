/**
 * @jest-environment node
 */
// info LSP 反向 workspace/applyEdit 落盘单元测试
// info 覆盖:文本编辑倒序应用 / CRLF 偏移 / changes 与 documentChanges / 资源操作 / 非法 uri 拒绝

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { TextEdit, WorkspaceEdit } from 'vscode-languageserver-protocol';
import { applyTextEdits, applyWorkspaceEditToDisk } from './lspWorkspaceEditApply';

// info 构造单行文本编辑
function edit(line: number, start: number, end: number, newText: string): TextEdit {
  return {
    range: {
      start: { line, character: start },
      end: { line, character: end },
    },
    newText,
  };
}

// info 创建临时目录与文件
function makeTempFile(name: string, content: string): { dir: string; filePath: string; uri: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-edit-'));
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, content, 'utf-8');
  return { dir, filePath, uri: pathToFileURL(filePath).toString() };
}

describe('applyTextEdits', () => {
  // info 单处替换
  it('应用单处文本替换', () => {
    expect(applyTextEdits('const a = 1;', [edit(0, 10, 11, '2')])).toBe('const a = 2;');
  });

  // info 多编辑按原文位置倒序应用，避免偏移漂移
  it('多编辑按位置倒序应用不漂移', () => {
    const text = 'alpha beta gamma';
    expect(applyTextEdits(text, [edit(0, 0, 5, 'A'), edit(0, 11, 16, 'G')])).toBe('A beta G');
  });

  // info CRLF 换行按原始行起点计算
  it('CRLF 文本跨行编辑保持换行符', () => {
    const text = 'line1\r\nline2\r\nline3';
    expect(applyTextEdits(text, [edit(1, 0, 5, 'LINE2')])).toBe('line1\r\nLINE2\r\nline3');
  });

  // info 无编辑返回原文
  it('空编辑返回原文', () => {
    expect(applyTextEdits('same', [])).toBe('same');
  });
});

describe('applyWorkspaceEditToDisk', () => {
  // info changes 形态按 uri 写入磁盘
  it('changes 形态写入磁盘并返回 applied', () => {
    const { dir, filePath, uri } = makeTempFile('a.ts', 'const a = 1;\n');
    try {
      const result = applyWorkspaceEditToDisk({ changes: { [uri]: [edit(0, 10, 11, '2')] } });
      expect(result).toEqual({ applied: true });
      expect(fs.readFileSync(filePath, 'utf-8')).toBe('const a = 2;\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info documentChanges 文本编辑与资源操作按序执行
  it('documentChanges 文本编辑后创建与重命名文件', () => {
    const { dir, filePath, uri } = makeTempFile('b.ts', 'old\n');
    const createdPath = path.join(dir, 'created.ts');
    const renamedPath = path.join(dir, 'renamed.ts');
    try {
      const workspaceEdit: WorkspaceEdit = {
        documentChanges: [
          {
            textDocument: { uri, version: 1 },
            edits: [edit(0, 0, 3, 'new')],
          },
          {
            kind: 'create',
            uri: pathToFileURL(createdPath).toString(),
          },
          {
            kind: 'rename',
            oldUri: pathToFileURL(createdPath).toString(),
            newUri: pathToFileURL(renamedPath).toString(),
          },
        ],
      };

      const result = applyWorkspaceEditToDisk(workspaceEdit);

      expect(result).toEqual({ applied: true });
      expect(fs.readFileSync(filePath, 'utf-8')).toBe('new\n');
      expect(fs.existsSync(createdPath)).toBe(false);
      expect(fs.readFileSync(renamedPath, 'utf-8')).toBe('');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 目录 rename 按路径整体移动，内部文件随之迁移
  it('目录 rename 整体移动目录项', () => {
    const { dir } = makeTempFile('seed.ts', 'seed\n');
    const srcDir = path.join(dir, 'src');
    const dstDir = path.join(dir, 'dst');
    fs.mkdirSync(srcDir);
    fs.writeFileSync(path.join(srcDir, 'a.ts'), 'a\n', 'utf-8');
    try {
      const result = applyWorkspaceEditToDisk({
        documentChanges: [
          { kind: 'rename', oldUri: pathToFileURL(srcDir).toString(), newUri: pathToFileURL(dstDir).toString() },
        ],
      });
      expect(result).toEqual({ applied: true });
      expect(fs.existsSync(srcDir)).toBe(false);
      expect(fs.readFileSync(path.join(dstDir, 'a.ts'), 'utf-8')).toBe('a\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 目录 rename 命中已存在目标时覆盖，失败可回滚恢复原目标
  it('目录 rename 覆盖已存在目标并在失败时回滚', () => {
    const { dir } = makeTempFile('seed.ts', 'seed\n');
    const srcDir = path.join(dir, 'src');
    const dstDir = path.join(dir, 'dst');
    fs.mkdirSync(srcDir);
    fs.mkdirSync(dstDir);
    fs.writeFileSync(path.join(srcDir, 'a.ts'), 'a\n', 'utf-8');
    fs.writeFileSync(path.join(dstDir, 'old.ts'), 'old\n', 'utf-8');
    try {
      const result = applyWorkspaceEditToDisk({
        documentChanges: [
          { kind: 'rename', oldUri: pathToFileURL(srcDir).toString(), newUri: pathToFileURL(dstDir).toString() },
          { kind: 'delete', uri: 'untitled:Invalid-dir' },
        ],
      });
      expect(result.applied).toBe(false);
      expect(result.rolledBack).toBe(true);
      expect(fs.readFileSync(path.join(srcDir, 'a.ts'), 'utf-8')).toBe('a\n');
      expect(fs.readFileSync(path.join(dstDir, 'old.ts'), 'utf-8')).toBe('old\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 非 file 协议 uri 拒绝落盘并给出原因
  it('非 file 协议 uri 拒绝落盘', () => {
    const result = applyWorkspaceEditToDisk({
      changes: {
        'untitled:Untitled-1': [edit(0, 0, 1, 'x')],
      },
    });
    expect(result.applied).toBe(false);
    expect(result.failureReason).toMatch(/file/);
  });

  // info delete 资源操作移除目标文件
  it('delete 资源操作删除目标文件', () => {
    const { dir, filePath, uri } = makeTempFile('gone.ts', 'old\n');
    try {
      const result = applyWorkspaceEditToDisk({ documentChanges: [{ kind: 'delete', uri }] });
      expect(result).toEqual({ applied: true });
      expect(fs.existsSync(filePath)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 编辑版本与打开缓冲版本不一致时拒绝落盘
  it('版本冲突拒绝落盘且不修改磁盘', () => {
    const { dir, filePath, uri } = makeTempFile('conflict.ts', 'alpha\n');
    try {
      const result = applyWorkspaceEditToDisk(
        { documentChanges: [{ textDocument: { uri, version: 2 }, edits: [edit(0, 0, 5, 'beta')] }] },
        { getOpenDocument: () => ({ version: 3, text: 'alpha-unsaved\n' }) },
      );
      expect(result.applied).toBe(false);
      expect(result.failureReason).toMatch(/版本/);
      expect(fs.readFileSync(filePath, 'utf-8')).toBe('alpha\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 后续条目失败时回滚已写入的文本编辑
  it('后续条目失败时回滚已写文本', () => {
    const { dir, filePath, uri } = makeTempFile('rollback.ts', 'alpha\n');
    try {
      const result = applyWorkspaceEditToDisk({
        documentChanges: [
          { textDocument: { uri, version: 1 }, edits: [edit(0, 0, 5, 'beta')] },
          { kind: 'delete', uri: 'untitled:Invalid-1' },
        ],
      });
      expect(result.applied).toBe(false);
      expect(result.rolledBack).toBe(true);
      expect(fs.readFileSync(filePath, 'utf-8')).toBe('alpha\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 回滚移除本次新建的文件
  it('后续条目失败时回滚新建文件', () => {
    const { dir } = makeTempFile('seed.ts', 'seed\n');
    const createdPath = path.join(dir, 'created.ts');
    try {
      const result = applyWorkspaceEditToDisk({
        documentChanges: [
          { kind: 'create', uri: pathToFileURL(createdPath).toString() },
          { kind: 'delete', uri: 'untitled:Invalid-2' },
        ],
      });
      expect(result.applied).toBe(false);
      expect(fs.existsSync(createdPath)).toBe(false);
      expect(fs.existsSync(path.join(dir, 'seed.ts'))).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 回滚恢复被删除文件的内容
  it('后续条目失败时回滚删除文件', () => {
    const { dir, filePath, uri } = makeTempFile('restore.ts', 'restore\n');
    try {
      const result = applyWorkspaceEditToDisk({
        documentChanges: [
          { kind: 'delete', uri },
          { kind: 'delete', uri: 'untitled:Invalid-3' },
        ],
      });
      expect(result.applied).toBe(false);
      expect(fs.readFileSync(filePath, 'utf-8')).toBe('restore\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 回滚重命名并恢复被覆盖的目标文件
  it('后续条目失败时回滚重命名', () => {
    const { dir, filePath, uri } = makeTempFile('source.ts', 'source\n');
    const targetPath = path.join(dir, 'target.ts');
    fs.writeFileSync(targetPath, 'target\n', 'utf-8');
    try {
      const result = applyWorkspaceEditToDisk({
        documentChanges: [
          {
            kind: 'rename',
            oldUri: uri,
            newUri: pathToFileURL(targetPath).toString(),
          },
          { kind: 'delete', uri: 'untitled:Invalid-4' },
        ],
      });
      expect(result.applied).toBe(false);
      expect(fs.readFileSync(filePath, 'utf-8')).toBe('source\n');
      expect(fs.readFileSync(targetPath, 'utf-8')).toBe('target\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 版本一致时以打开缓冲文本为基线，避免覆盖未保存内容
  it('版本一致时基于打开缓冲文本落盘', () => {
    const { dir, filePath, uri } = makeTempFile('buffer.ts', 'alpha\n');
    try {
      const result = applyWorkspaceEditToDisk(
        { documentChanges: [{ textDocument: { uri, version: 5 }, edits: [edit(0, 0, 5, 'beta')] }] },
        { getOpenDocument: () => ({ version: 5, text: 'alpha-saved\n' }) },
      );
      expect(result).toEqual({ applied: true });
      expect(fs.readFileSync(filePath, 'utf-8')).toBe('beta-saved\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
