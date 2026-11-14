/**
 * workspaceWindowRootResolve — 窗口 → 工作区根/身份键解析与按根、按路径的持有窗口查询。
 *
 * 有窗口身份但未登记按显式空工作区处理；仅无窗口身份（winId 缺省）回落全局快照 legacy 路径。
 * 平台窗口仅借用身份解析，不参与业主查询与打开/聚焦目标。
 */

import path from 'node:path';
import { normRootKey } from '../../types/ide/workspaceFolders';
import { folderIdentityOf, readWorkspaceSnapshotV2, workspaceFileIdentityOf } from './workspaceSnapshot';
import {
  isPlatformWindow,
  listWindowRootEntries,
  readWindowRootEntry,
  type WindowRootEntry,
} from './workspaceWindowRootRegistry';

/**
 * 读取调用方窗口条目：
 * 有窗口身份但未登记按显式空条目返回（空工作区，不回落全局快照）；
 * 仅无窗口身份（winId 缺省）返回 undefined，由调用方走全局快照 legacy 路径。
 */
export function readWindowRootEntryForCaller(yunaWinId?: string): WindowRootEntry | undefined {
  if (!yunaWinId) {
    return undefined;
  }
  return readWindowRootEntry(yunaWinId) ?? { root: null, configPath: null };
}

/**
 * 读取给定窗口生效的工作区根：
 * 已登记窗口用自身根（含显式空）；有窗口身份但未登记按空工作区处理；
 * 仅无窗口身份（winId 缺省）回落全局快照（legacy 兜底）。
 */
export function readIdeRootForWindow(yunaWinId?: string): string | null {
  if (!yunaWinId) {
    return readWorkspaceSnapshotV2().root;
  }
  return readWindowRootEntry(yunaWinId)?.root ?? null;
}

/**
 * 读取给定窗口生效的身份键：
 * 已登记窗口按自身根/configPath 派生；有窗口身份但未登记返回空；
 * 仅无窗口身份（winId 缺省）回落全局快照身份（legacy 兜底）。
 */
export function readIdeIdentityForWindow(yunaWinId?: string): string | null {
  if (!yunaWinId) {
    const snapshot = readWorkspaceSnapshotV2();
    if (!snapshot.root) {
      return null;
    }
    return snapshot.identity ?? folderIdentityOf(snapshot.root);
  }
  const entry = readWindowRootEntry(yunaWinId);
  return entry ? windowIdentityOf(entry) : null;
}

/**
 * 由窗口条目推导生效身份键：
 * configPath 挂载 → file/untitled 文件身份；目录挂载 → 恒为自身目录 folder 身份。
 * info 目录挂载不再借用全局快照身份：同根双开时若跟随 agent 侧的 folder→untitled/file
 * info 升级，窗口的会话列表会漂移到别的身份键，表现为「窗口项目与对话列表对不上」。
 */
export function windowIdentityOf(entry: WindowRootEntry): string | null {
  if (!entry.root) {
    return null;
  }
  if (entry.configPath) {
    return workspaceFileIdentityOf(entry.configPath);
  }
  return folderIdentityOf(entry.root);
}

/**
 * 判定某身份键是否被「其他窗口」持有（除 exceptWinId 外）。
 * 多窗口共享同一工作区载体（同一 .yuna-workspace 文件）时共享同一身份键，
 * 另存为等身份迁移不得清空该共享槽，否则其他窗口的参考记忆与会话会静默失联。
 */
export function hasOtherWindowHoldingIdentity(
  identity: string,
  exceptWinId: string,
): boolean {
  for (const [winId, entry] of listWindowRootEntries()) {
    // info 平台窗口仅借用身份解析，不作为其他业主参与判定
    if (isPlatformWindow(winId)) {
      continue;
    }
    if (winId !== exceptWinId && windowIdentityOf(entry) === identity) {
      return true;
    }
  }
  return false;
}

/** 按根路径查找持有该工作区的窗口 id（归一比较；未命中返回 null） */
export function findWindowRootByPath(absRoot: string): string | null {
  const target = normRootKey(path.resolve(absRoot));
  for (const [winId, entry] of listWindowRootEntries()) {
    // info 平台窗口不作为打开/聚焦目标
    if (isPlatformWindow(winId)) {
      continue;
    }
    if (entry.root && normRootKey(entry.root) === target) {
      return winId;
    }
  }
  return null;
}

/** 按文件绝对路径查找包含它的窗口根（路径包含；未命中返回 null） */
export function findWindowRootContainingFile(absFile: string): string | null {
  const fileNorm = normRootKey(path.resolve(absFile));
  for (const [winId, entry] of listWindowRootEntries()) {
    // info 平台窗口不作为打开/聚焦目标
    if (isPlatformWindow(winId)) {
      continue;
    }
    if (!entry.root) {
      continue;
    }
    const rootNorm = normRootKey(entry.root);
    if (fileNorm === rootNorm || fileNorm.startsWith(`${rootNorm}/`)) {
      return winId;
    }
  }
  return null;
}
