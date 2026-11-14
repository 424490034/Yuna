/**
 * workspaceWindowRoots — 窗口工作区根注册表与解析入口（薄 re-export，调用方零改动）。
 *
 * 职责拆分：
 * - workspaceWindowRootRegistry：注册表状态、平台窗口标记与注册/注销/最近列表；
 * - workspaceWindowRootResolve：窗口 → 根/身份键解析与持有窗口查询；
 * - workspaceWindowTargets：打开目标决策、按窗口根组装 folder、终端 cwd 解析。
 */

export {
  clearWindowRootsForTest,
  isPlatformWindow,
  listRegisteredWindowRoots,
  markPlatformWindow,
  readInheritedWorkspaceSeed,
  readWindowRoot,
  readWindowRootEntry,
  recordRecentPath,
  registerWindowRoot,
  registerWindowRootIfVacant,
  unmarkPlatformWindow,
  unregisterWindowRoot,
} from './workspaceWindowRootRegistry';
export type {
  RegisterWindowRootIfVacantResult,
  WindowRootEntry,
} from './workspaceWindowRootRegistry';

export {
  findWindowRootByPath,
  findWindowRootContainingFile,
  hasOtherWindowHoldingIdentity,
  readIdeIdentityForWindow,
  readIdeRootForWindow,
  readWindowRootEntryForCaller,
  windowIdentityOf,
} from './workspaceWindowRootResolve';

export {
  buildFoldersForWindowEntry,
  buildFoldersForWindowRoot,
  resolveFileOpenTarget,
  resolveTerminalCwdForWindow,
  resolveWorkspaceOpenTarget,
} from './workspaceWindowTargets';
export type {
  FileOpenTargetDecision,
  WorkspaceOpenTargetDecision,
} from './workspaceWindowTargets';
