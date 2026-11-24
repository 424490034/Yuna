/**
 * workspaceSnapshot — 工作区持久化快照入口（薄 re-export，调用方零改动）。
 *
 * 职责拆分：
 * - workspaceSnapshotStore：store 实例、快照读写与身份键派生；
 * - workspaceSnapshotSeed：启动种子结算（孤儿清理与回挂修复）；
 * - workspaceSnapshotIdentity：身份解析、参考项目记忆与 folder 物化。
 */

export {
  clearWorkspaceSnapshotStore,
  folderIdentityOf,
  isUntitledConfigPath,
  mergeRecentPaths,
  readIdeWorkspaceRoot,
  readWorkspaceSnapshotV2,
  resolveStartupConfigPath,
  workspaceFileIdentityOf,
  workspaceStore,
  writeWorkspaceSnapshotV2,
} from './workspaceSnapshotStore';
export type { IdeWorkspaceSnapshotV2 } from './workspaceSnapshotStore';

export { resetStartupSeedSettleForTest, settleStartupUntitledSeedSync } from './workspaceSnapshotSeed';
export type { StartupSeedSettleResult } from './workspaceSnapshotSeed';

export {
  buildCurrentFolders,
  isWorkspaceIdentityKey,
  mainRootOfIdentity,
  migrateLegacyRefsKeys,
  normalizeIdentityKey,
  readIdeWorkspaceIdentity,
  readRefsForIdentity,
  readRefsForIdentityWithFile,
  resolveTerminalCwd,
  resolveWorkspaceIdentityPreference,
} from './workspaceSnapshotIdentity';
