/** 待处理磁力元数据观测器 */
export interface PendingMagnetMetadataObserver {
  /** 判断 GID 是否由元数据会话持有 */
  isOwnedGid(gid: string): boolean;
}

/**
 * 判断任务是否应在普通下载列表中跳过
 * 元数据任务仅用于获取种子信息，不应作为普通下载项展示或通知
 * @param gid 任务 GID
 * @param observer 元数据观测器
 * @returns 是否跳过
 */
export const shouldSkipForPendingMagnetMetadata = (
  gid: string,
  observer: PendingMagnetMetadataObserver | null,
): boolean => observer?.isOwnedGid(gid) === true;
