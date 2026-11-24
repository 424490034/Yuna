/**
 * workspaceFileIndexSingleton — 工作区文件索引进程级单例。
 *
 * 供 agent 与渲染侧共享同一索引实例；多根工作区（主根 + 参考根）共用同一查询缓存，
 * 按规范化根键隔离，根增删/子树失效只影响对应根；`invalidate` 由写/删/重命名与文件监听驱动，
 * 保证单一缓存源、避免各消费方各自全树重扫。
 */

import { createWorkspaceFileIndexService, type WorkspaceFileIndexService } from './workspaceFileIndexService';
import { createDefaultWorkspaceIndexSnapshotStore } from './workspaceIndexSnapshotStore';

/** 进程级单例（惰性创建，默认 fs.promises IO、默认缓存策略与快照持久化） */
let shared: WorkspaceFileIndexService | undefined;

/** 取工作区文件索引单例 */
export function getWorkspaceFileIndex(): WorkspaceFileIndexService {
  if (!shared) {
    // info 启动即挂载落盘快照：进程重启后首次查询可命中 warm 快照，避免全树重扫
    const snapshotStore = createDefaultWorkspaceIndexSnapshotStore();
    shared = snapshotStore
      ? createWorkspaceFileIndexService({ snapshotStore })
      : createWorkspaceFileIndexService();
    // info 后台清理过期/超量快照，防长期累积占用磁盘
    void snapshotStore?.prune().catch(() => {});
  }
  return shared;
}

/**
 * 失效索引（写/删/重命名成功后调用）。
 * @param prefix 目标路径（可选；无则清空全部缓存）
 */
export function invalidateWorkspaceFileIndex(prefix?: string): void {
  getWorkspaceFileIndex().invalidate(prefix);
}

/**
 * 根迁移重建（会话目录缺失/移动后调用）。
 * 同目录不重建，同一迁移只重建一次，恢复路径可逐轮安全调用。
 * @param recordedRoot 会话记录的旧根
 * @param currentRoot 当前生效的新根
 * @returns 是否执行了重建
 */
export function rebaseWorkspaceFileIndex(recordedRoot: string, currentRoot: string): boolean {
  return getWorkspaceFileIndex().rebaseRoot(recordedRoot, currentRoot);
}

/**
 * 批量失效工作区文件索引（外部文件监听聚合后调用）。
 * @param prefixes 受影响的绝对路径列表
 */
export function invalidateWorkspaceFileIndexMany(prefixes: readonly string[]): void {
  if (prefixes.length === 0) {
    return;
  }
  getWorkspaceFileIndex().invalidateMany(prefixes);
}
