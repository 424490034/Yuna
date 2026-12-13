// info LSP 反向 workspace/applyEdit 落盘：把服务器下发的 WorkspaceEdit 应用到文件系统
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TextEdit, WorkspaceEdit } from 'vscode-languageserver-protocol';
import { LspWorkspaceEditTransaction } from './lspWorkspaceEditTransaction';

/** 应用结果（失败时携带原因，调用方原样回给服务器） */
export interface ApplyWorkspaceEditResult {
  // info 是否全部应用成功
  applied: boolean;
  // info 失败原因（applied=false 时存在）
  failureReason?: string;
  // info 失败后是否已回滚到编辑前状态
  rolledBack?: boolean;
}

/** 打开缓冲快照（版本号 + 当前全文） */
export interface OpenDocumentSnapshot {
  // info 缓冲当前版本号
  version: number;
  // info 缓冲当前全文
  text: string;
}

/** 落盘上下文（调用方提供打开缓冲查询，缺失时退回纯磁盘读写） */
export interface ApplyWorkspaceEditOptions {
  // info 按 uri 取打开缓冲快照，未打开返回 null
  getOpenDocument?: (uri: string) => OpenDocumentSnapshot | null;
}

/** 单文档变更条目（textDocument + edits） */
interface TextDocumentChange {
  // info 目标文档（version 为服务器计算编辑时基于的版本）
  textDocument?: { uri?: string; version?: number };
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

/** 目录项本身是否存在（不跟随符号链接，悬空链接按存在处理） */
function entryExists(target: string): boolean {
  try {
    fs.lstatSync(target);
    return true;
  } catch {
    return false;
  }
}

/**
 * 应用文本编辑到单个文件。
 * 有打开缓冲时以缓冲全文为基线，并比对编辑基准版本，避免覆盖未保存内容。
 */
function applyTextEditsToFile(
  uri: string | undefined,
  rawEdits: unknown,
  baseVersion: number | undefined,
  options: ApplyWorkspaceEditOptions,
  transaction: LspWorkspaceEditTransaction,
): void {
  const filePath = filePathOf(uri);
  const edits = Array.isArray(rawEdits) ? (rawEdits as TextEdit[]) : [];
  if (edits.length === 0) {
    return;
  }
  const snapshot = uri ? options.getOpenDocument?.(uri) ?? null : null;
  // info 编辑基准版本与缓冲当前版本不一致时拒绝落盘，交由服务器重新计算
  if (snapshot && baseVersion !== undefined && baseVersion !== snapshot.version) {
    throw new Error(
      `文档版本冲突：${uri ?? ''}（编辑基准 v${baseVersion}，缓冲当前 v${snapshot.version}），未落盘`,
    );
  }
  const content = snapshot ? snapshot.text : fs.readFileSync(filePath, 'utf-8');
  const next = applyTextEdits(content, edits);
  // info 写前登记原文，任一条目失败时据此恢复
  transaction.record(() => {
    fs.writeFileSync(filePath, content, 'utf-8');
  });
  fs.writeFileSync(filePath, next, 'utf-8');
}

/** 应用单个资源操作并登记回滚动作 */
function applyResourceChange(change: ResourceChange, transaction: LspWorkspaceEditTransaction): void {
  if (change.kind === 'create') {
    const filePath = filePathOf(change.uri);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, '', 'utf-8');
      // info 仅回滚本次新建的文件，原本存在的文件保持不变
      transaction.record(() => {
        fs.rmSync(filePath, { force: true });
      });
    }
    return;
  }
  if (change.kind === 'rename') {
    const from = filePathOf(change.oldUri);
    const to = filePathOf(change.newUri);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    // info 重命名移动最终目录项：文件、目录、符号链接（含悬空链接）均按路径整体移动，
    // info 祖先目录差异由 rename 语义吸收，不额外跟随；目标已存在时先移入同目录临时名以便回滚
    let backup: string | null = null;
    if (entryExists(to)) {
      let sameEntry = false;
      try {
        const fromStat = fs.statSync(from);
        const toStat = fs.statSync(to);
        // info 大小写不敏感文件系统上仅改大小写时两个路径指向同一 inode，原地改名即可
        sameEntry = fromStat.dev === toStat.dev && fromStat.ino === toStat.ino;
      } catch {
        // info 源缺失或目标不可 stat：按独立条目处理，走备份路径
      }
      if (!sameEntry) {
        backup = `${to}.lsp-rename-backup-${process.pid}-${Date.now()}`;
        fs.renameSync(to, backup);
      }
    }
    try {
      fs.renameSync(from, to);
    } catch (error) {
      // info 移动失败：先把被移走的目标恢复原位，再向上抛出，由事务整体回滚
      if (backup && entryExists(backup)) {
        try {
          fs.renameSync(backup, to);
        } catch {
          // info 目标恢复失败时保留备份文件，事务回滚会再次尝试
        }
      }
      throw error;
    }
    // info 回滚：把新位置移回旧位置，再恢复被覆盖的目标
    transaction.record(() => {
      if (entryExists(to)) {
        fs.renameSync(to, from);
      }
      if (backup && entryExists(backup)) {
        fs.renameSync(backup, to);
      }
    });
    return;
  }
  if (change.kind === 'delete') {
    const filePath = filePathOf(change.uri);
    const content = fs.existsSync(filePath) && fs.statSync(filePath).isFile() ? fs.readFileSync(filePath) : null;
    fs.rmSync(filePath, { force: true, recursive: true });
    if (content) {
      // info 回滚被删除的文件内容
      transaction.record(() => {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, content);
      });
    }
  }
}

/** 应用 documentChanges（文本编辑与资源操作按服务器下发顺序执行） */
function applyDocumentChanges(
  changes: readonly unknown[],
  options: ApplyWorkspaceEditOptions,
  transaction: LspWorkspaceEditTransaction,
): void {
  for (const change of changes) {
    if (!change || typeof change !== 'object') {
      continue;
    }
    const entry = change as ResourceChange & TextDocumentChange;
    if (entry.kind) {
      applyResourceChange(entry, transaction);
      continue;
    }
    applyTextEditsToFile(
      entry.textDocument?.uri,
      entry.edits,
      entry.textDocument?.version,
      options,
      transaction,
    );
  }
}

/** 应用 changes（uri → 文本编辑数组，无版本信息） */
function applyChanges(
  changes: Record<string, TextEdit[]> | undefined,
  options: ApplyWorkspaceEditOptions,
  transaction: LspWorkspaceEditTransaction,
): void {
  for (const [uri, edits] of Object.entries(changes ?? {})) {
    applyTextEditsToFile(uri, edits, undefined, options, transaction);
  }
}

/**
 * 把服务器下发的 WorkspaceEdit 应用到磁盘。
 * 任一条目失败即回滚已完成条目并返回 applied=false（与 failureHandling=abort 声明一致）。
 */
export function applyWorkspaceEditToDisk(
  edit: WorkspaceEdit | undefined,
  options: ApplyWorkspaceEditOptions = {},
): ApplyWorkspaceEditResult {
  if (!edit) {
    return { applied: false, failureReason: '缺少 workspace edit' };
  }
  const transaction = new LspWorkspaceEditTransaction();
  try {
    applyDocumentChanges(edit.documentChanges ?? [], options, transaction);
    applyChanges(edit.changes, options, transaction);
    return { applied: true };
  } catch (error) {
    transaction.rollback();
    return {
      applied: false,
      failureReason: error instanceof Error ? error.message : String(error),
      rolledBack: true,
    };
  }
}
