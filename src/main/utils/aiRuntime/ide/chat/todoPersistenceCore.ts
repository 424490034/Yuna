/**
 * todoPersistenceCore — 待办持久化 IO 层
 *
 * 语义：待办是会话级状态，需跨进程重启保留（外部实现的等价能力是「todo 随会话
 * 条目持久化，重启后从分支重建」）。本实现把待办列表落在工作区内的独立文件
 * `.yuna/local/todos/<threadId>.json`，会话打开时回灌到内存态。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { TodoItem } from './todoCore';

/** 待办文件相对目录（工作区内） */
export const TODO_PERSIST_REL_DIR = '.yuna/local/todos';

/** 待办文件绝对路径 */
export function todoPersistPath(workspaceRoot: string, threadId: string): string {
  return join(workspaceRoot, ...TODO_PERSIST_REL_DIR.split('/'), `${threadId}.json`);
}

/**
 * 写入待办列表（同步写，失败返回 false——待办仍在内存态，不阻断流程）
 */
export function saveTodoList(
  workspaceRoot: string,
  threadId: string,
  items: readonly TodoItem[],
): boolean {
  const path = todoPersistPath(workspaceRoot, threadId);
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ threadId, items }, null, 0), 'utf8');
    return true;
  } catch {
    return false;
  }
}

/**
 * 读取待办列表（文件不存在或内容损坏时返回 null）
 */
export function loadTodoList(workspaceRoot: string, threadId: string): TodoItem[] | null {
  const path = todoPersistPath(workspaceRoot, threadId);
  if (!existsSync(path)) {
    return null;
  }
  try {
    const raw = readFileSync(path, 'utf8');
    const parsed = JSON.parse(raw) as { items?: unknown };
    if (!Array.isArray(parsed.items)) {
      return null;
    }
    return parsed.items as TodoItem[];
  } catch {
    return null;
  }
}
