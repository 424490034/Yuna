import { useMemo } from 'react';
import { useDownloadTasks } from '../../../pages/Downloads/hooks/useDownloadTasks';
import type { DownloadTaskView } from '../../../pages/Downloads/types';

/** 活动任务索引 */
export interface ActiveTaskIndex {
  /** 活动任务地址集合 */
  activeUris: Set<string>;
  /** 活动任务 BT InfoHash 集合 */
  activeHashes: Set<string>;
  /** 地址归属的任务 */
  uriOwners: Map<string, DownloadTaskView>;
  /** InfoHash 归属的任务 */
  hashOwners: Map<string, DownloadTaskView>;
}

/** 活动状态集合 */
const ACTIVE_STATUS = ['active', 'waiting', 'paused'];

/**
 * 汇总活动任务地址与 InfoHash，用于冲突检测
 * @returns 活动任务索引
 */
export const useActiveTaskIndex = (): ActiveTaskIndex => {
  const { tasks } = useDownloadTasks();
  const uriOwners = useMemo(() => {
    const owners = new Map<string, DownloadTaskView>();
    tasks
      .filter((task) => ACTIVE_STATUS.includes(task.status))
      .forEach((task) => {
        task.uris.forEach((uri) => {
          if (!owners.has(uri)) {
            owners.set(uri, task);
          }
        });
      });
    return owners;
  }, [tasks]);
  const hashOwners = useMemo(() => {
    const owners = new Map<string, DownloadTaskView>();
    tasks
      .filter(
        (task) =>
          ACTIVE_STATUS.includes(task.status) && Boolean(task.infoHash),
      )
      .forEach((task) => {
        const hash = task.infoHash?.trim().toLowerCase();
        if (hash && !owners.has(hash)) {
          owners.set(hash, task);
        }
      });
    return owners;
  }, [tasks]);
  const activeUris = useMemo(() => new Set(uriOwners.keys()), [uriOwners]);
  const activeHashes = useMemo(() => new Set(hashOwners.keys()), [hashOwners]);
  return { activeUris, activeHashes, uriOwners, hashOwners };
};
