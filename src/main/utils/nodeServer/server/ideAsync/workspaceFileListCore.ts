import { IGNORED_DIR_NAMES } from './workspaceGuardCore';
import { getWorkspaceFileIndex } from '../../../aiRuntime/ide/chat/workspaceFileIndexSingleton';

/** 递归列文件上限（防止超大仓库拖垮主进程） */
export const MAX_LIST_FILES = 5000;

/**
 * 收集工作区文件相对路径（单一来源：共享工作区文件索引快照）。
 * 复用索引服务的缓存与写后子树失效，避免 quickOpen/listFiles/符号搜索各自全树重扫。
 * @param root 工作区根绝对路径
 * @param maxFiles 文件枚举上限
 */
export async function collectFiles(root: string, maxFiles = MAX_LIST_FILES): Promise<string[]> {
  return getWorkspaceFileIndex().list(root, {
    includeDotDirs: false,
    ignoreDirs: [...IGNORED_DIR_NAMES],
    maxFiles,
    followLinks: 'never',
    detail: 'minimal',
    order: 'path',
  });
}
