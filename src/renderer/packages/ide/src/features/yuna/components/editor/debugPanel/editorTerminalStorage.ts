/**
 * editor 终端 pane 树持久化：按工作区根派生存储键 + 键内按 yunaWinId 分桶。
 * 读取仅取当前窗口条目，避免其他窗口或应用重启后恢复出别处终端布局。
 */

import { readLocal, writeLocal } from '../../../../../../../agent-chat/src/utils/localStore';
import {
  parseWindowScopedEnvelope,
  readWindowScopedEntry,
  readWindowStorageId,
  writeWindowScopedEntry,
} from '../../../utils/windowScopedStorage';
import {
  deserializePaneTree,
  serializePaneTree,
  type TerminalPaneTree,
} from '../../terminalShared/terminalSplitLayout';

/** pane 树存储键前缀（实际键按工作区根拼接） */
const TERMINAL_PANE_TREE_KEY_PREFIX = 'yuna:editor-terminal-pane-tree-v1';

/** 规范化工作区根（去空白、反斜杠转正斜杠、去尾斜杠、转小写） */
function normalizeWorkspaceRoot(workspace: string | null | undefined): string {
  return (workspace ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 按工作区根派生 pane 树存储键；无工作区返回 null */
export function editorTerminalPaneTreeStorageKey(
  workspace: string | null | undefined,
): string | null {
  const rootKey = normalizeWorkspaceRoot(workspace);
  return rootKey ? `${TERMINAL_PANE_TREE_KEY_PREFIX}:${rootKey}` : null;
}

/** 读取当前窗口在当前工作区的 pane 树（无条目返回 null，不回落其他窗口） */
export function loadEditorTerminalPaneTree(
  workspace: string | null | undefined,
  windowId: string = readWindowStorageId(),
): TerminalPaneTree {
  const storageKey = editorTerminalPaneTreeStorageKey(workspace);
  if (!storageKey) {
    return null;
  }
  const raw = readLocal(storageKey);
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null;
  }
  const envelope = parseWindowScopedEnvelope<unknown>(raw);
  if (!envelope) {
    return null;
  }
  const own = readWindowScopedEntry(envelope, windowId);
  if (!own) {
    return null;
  }
  return deserializePaneTree(own.value);
}

/** 写入当前窗口在当前工作区的 pane 树（保留其他窗口条目；空树写 null 墓碑） */
export function saveEditorTerminalPaneTree(args: {
  workspace: string | null | undefined;
  tree: TerminalPaneTree;
  windowId?: string;
  mtime?: number;
}): void {
  const storageKey = editorTerminalPaneTreeStorageKey(args.workspace);
  if (!storageKey) {
    return;
  }
  const raw = readLocal(storageKey);
  const next = writeWindowScopedEntry<string | null>({
    raw: typeof raw === 'string' ? raw : undefined,
    winId: args.windowId ?? readWindowStorageId(),
    value: serializePaneTree(args.tree),
    mtime: args.mtime,
  });
  writeLocal(storageKey, next);
}
