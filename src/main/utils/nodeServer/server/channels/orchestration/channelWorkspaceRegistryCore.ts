/**
 * channelWorkspaceRegistryCore — 已登记工作区枚举纯核心
 *
 * 汇总当前工作区、最近工作区与窗口工作区，按归一化路径去重并过滤不存在目录；
 * 编排只允许操作该清单内的根，禁止模型传入任意文件系统路径。
 */

import fs from 'node:fs';
import path from 'node:path';
import { normRootKey } from '../../../types/ide/workspaceFolders';
import {
  readWorkspaceSnapshotV2,
  type IdeWorkspaceSnapshotV2,
} from '../../ideAsync/workspaceSnapshot';
import { listRegisteredWindowRoots } from '../../ideAsync/workspaceWindowRoots';

/** 已登记工作区条目 */
export interface RegisteredWorkspace {
  /** 绝对根路径 */
  root: string;
  /** 展示名 */
  name: string;
  /** 是否当前工作区 */
  isCurrent: boolean;
}

/** 枚举输入 */
export interface CollectRegisteredWorkspacesInput {
  /** 工作区快照 */
  snapshot: Pick<IdeWorkspaceSnapshotV2, 'root' | 'recents'>;
  /** 窗口根列表 */
  windowRoots: readonly string[];
  /** 目录存在性判定（测试可注入） */
  isDirectory?: (root: string) => boolean;
}

/** 判断目录是否存在 */
function defaultIsDirectory(root: string): boolean {
  try {
    return fs.statSync(root).isDirectory();
  } catch {
    return false;
  }
}

/** 从根路径生成展示名 */
function workspaceNameOf(root: string): string {
  const normalized = root.replace(/[\\/]+$/, '');
  const base = path.basename(normalized);
  return base || normalized;
}

/** 收集已登记工作区（当前 → 最近 → 窗口） */
export function collectRegisteredWorkspaces(
  input: CollectRegisteredWorkspacesInput,
): RegisteredWorkspace[] {
  const isDirectory = input.isDirectory ?? defaultIsDirectory;
  const currentRoot = input.snapshot.root ? path.resolve(input.snapshot.root) : '';
  const currentKey = currentRoot ? normRootKey(currentRoot) : '';
  const seen = new Set<string>();
  const result: RegisteredWorkspace[] = [];

  const push = (rawRoot: string, isCurrent: boolean): void => {
    const root = path.resolve(rawRoot);
    const key = normRootKey(root);
    if (seen.has(key) || !isDirectory(root)) {
      return;
    }
    seen.add(key);
    result.push({
      root,
      name: workspaceNameOf(root),
      isCurrent,
    });
  };

  if (currentRoot) {
    push(currentRoot, true);
  }
  for (const root of input.snapshot.recents) {
    if (root.trim()) {
      push(root, currentKey !== '' && normRootKey(root) === currentKey);
    }
  }
  for (const root of input.windowRoots) {
    if (root.trim()) {
      push(root, currentKey !== '' && normRootKey(root) === currentKey);
    }
  }
  return result;
}

/** 默认读取已登记工作区 */
export function listRegisteredWorkspaces(): RegisteredWorkspace[] {
  const snapshot = readWorkspaceSnapshotV2();
  const windowRoots = listRegisteredWindowRoots().map((entry) => entry.root);
  return collectRegisteredWorkspaces({ snapshot, windowRoots });
}

/** 判断根是否在已登记清单内 */
export function isRegisteredWorkspaceRoot(
  root: string,
  workspaces: readonly RegisteredWorkspace[],
): boolean {
  const target = normRootKey(path.resolve(root));
  return workspaces.some((workspace) => normRootKey(workspace.root) === target);
}

/** 按根查找已登记工作区 */
export function findRegisteredWorkspace(
  root: string,
  workspaces: readonly RegisteredWorkspace[],
): RegisteredWorkspace | null {
  const target = normRootKey(path.resolve(root));
  return (
    workspaces.find((workspace) => normRootKey(workspace.root) === target) ?? null
  );
}
