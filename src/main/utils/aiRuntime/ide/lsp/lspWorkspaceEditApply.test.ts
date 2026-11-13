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
});
