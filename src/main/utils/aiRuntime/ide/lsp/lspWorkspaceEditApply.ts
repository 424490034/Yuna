// info LSP 反向 workspace/applyEdit 落盘：把服务器下发的 WorkspaceEdit 应用到文件系统
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TextEdit, WorkspaceEdit } from 'vscode-languageserver-protocol';

/** 应用结果（失败时携带原因，调用方原样回给服务器） */
export interface ApplyWorkspaceEditResult {
  // info 是否全部应用成功
  applied: boolean;
  // info 失败原因（applied=false 时存在）
  failureReason?: string;
}

/** 单文档变更条目（textDocument + edits） */
interface TextDocumentChange {
  // info 目标文档
  textDocument?: { uri?: string };
  // info 文本编辑列表
  edits?: unknown;
}

/** 资源操作条目（create / rename / delete） */
interface ResourceChange {
  // info 操作类型
  kind?: string;
  // info 目标 uri
  uri?: string;
  // info 重命名前 uri
  oldUri?: string;
  // info 重命名后 uri
  newUri?: string;
}

/** 按行起点切分文本，保留原始换行符（CRLF / LF / CR 均可） */
function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\r') {
      if (text[index + 1] === '\n') {
        index += 1;
      }
      starts.push(index + 1);
    } else if (char === '\n') {
      starts.push(index + 1);
    }
  }
  return starts;
}

/** LSP 位置（0 起始）换算为文本偏移；越界收敛到文本末尾 */
function offsetAt(text: string, lineStarts: readonly number[], line: number, character: number): number {
  if (line < 0) {
    return 0;
  }
  if (line >= lineStarts.length) {
    return text.length;
  }
  const lineStart = lineStarts[line]!;
  const lineEnd = line + 1 < lineStarts.length ? lineStarts[line + 1]! : text.length;
  return Math.min(lineStart + Math.max(0, character), lineEnd);
}

/** 按原文位置倒序应用文本编辑，避免前序编辑改变后续偏移 */
export function applyTextEdits(text: string, edits: readonly TextEdit[]): string {
  if (edits.length === 0) {
    return text;
  }
  const lineStarts = computeLineStarts(text);
  const sorted = [...edits].sort((left, right) => {
    if (left.range.start.line !== right.range.start.line) {
      return right.range.start.line - left.range.start.line;
    }
    return right.range.start.character - left.range.start.character;
  });
  let result = text;
  for (const edit of sorted) {
    // info 偏移按原文坐标计算；倒序应用保证前序编辑不改变后续偏移
    const start = offsetAt(text, lineStarts, edit.range.start.line, edit.range.start.character);
    const end = offsetAt(text, lineStarts, edit.range.end.line, edit.range.end.character);
    result = `${result.slice(0, start)}${edit.newText}${result.slice(Math.max(start, end))}`;
  }
  return result;
}

/** file 协议 uri 转绝对路径；其他协议抛错 */
function filePathOf(uri: string | undefined): string {
  if (!uri || !uri.startsWith('file:')) {
    throw new Error(`仅支持 file 协议 uri: ${uri ?? ''}`);
  }
  return fileURLToPath(uri);
}

/** 应用文本编辑到单个文件（读改写；文件不存在时由调用方处理） */
function applyTextEditsToFile(uri: string | undefined, rawEdits: unknown): void {
  const filePath = filePathOf(uri);
  const edits = Array.isArray(rawEdits) ? (rawEdits as TextEdit[]) : [];
  if (edits.length === 0) {
    return;
  }
  const content = fs.readFileSync(filePath, 'utf-8');
  fs.writeFileSync(filePath, applyTextEdits(content, edits), 'utf-8');
}

/** 应用单个资源操作 */
function applyResourceChange(change: ResourceChange): void {
  if (change.kind === 'create') {
    const filePath = filePathOf(change.uri);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, '', 'utf-8');
    }
    return;
  }
  if (change.kind === 'rename') {
    const from = filePathOf(change.oldUri);
    const to = filePathOf(change.newUri);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (fs.existsSync(to)) {
      fs.rmSync(to, { force: true });
    }
    fs.renameSync(from, to);
    return;
  }
  if (change.kind === 'delete') {
    fs.rmSync(filePathOf(change.uri), { force: true });
  }
}

/** 应用 documentChanges（文本编辑与资源操作按服务器下发顺序执行） */
function applyDocumentChanges(changes: readonly unknown[]): void {
  for (const change of changes) {
    if (!change || typeof change !== 'object') {
      continue;
    }
    const entry = change as ResourceChange & TextDocumentChange;
    if (entry.kind) {
      applyResourceChange(entry);
      continue;
    }
    applyTextEditsToFile(entry.textDocument?.uri, entry.edits);
  }
}

/** 应用 changes（uri → 文本编辑数组） */
function applyChanges(changes: Record<string, TextEdit[]> | undefined): void {
  for (const [uri, edits] of Object.entries(changes ?? {})) {
    applyTextEditsToFile(uri, edits);
  }
}

/**
 * 把服务器下发的 WorkspaceEdit 应用到磁盘。
 * 任一条目失败即终止并返回 applied=false（与 failureHandling=abort 声明一致）。
 */
export function applyWorkspaceEditToDisk(edit: WorkspaceEdit | undefined): ApplyWorkspaceEditResult {
  if (!edit) {
    return { applied: false, failureReason: '缺少 workspace edit' };
  }
  try {
    applyDocumentChanges(edit.documentChanges ?? []);
    applyChanges(edit.changes);
    return { applied: true };
  } catch (error) {
    return {
      applied: false,
      failureReason: error instanceof Error ? error.message : String(error),
    };
  }
}
