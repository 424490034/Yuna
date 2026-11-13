import { useMemo } from 'react';
import { useDownloadTasks } from '../../../pages/Downloads/hooks/useDownloadTasks';

/** 进行中任务索引 */
export interface ActiveTaskIndex {
  /** 进行中任务链接 */
  activeUris: Set<string>;
  /** 进行中 BT InfoHash */
  activeHashes: Set<string>;
}

/** 进行中状态集合 */
const ACTIVE_STATUS = ['active', 'waiting', 'paused'];

/**
 * 汇总进行中任务链接与 InfoHash，用于重复提示
 * @returns 任务索引
 */
export const useActiveTaskIndex = (): ActiveTaskIndex => {
  const { tasks } = useDownloadTasks();
  const activeUris = useMemo(
    () =>
      new Set(
        tasks
          .filter((task) => ACTIVE_STATUS.includes(task.status))
          .flatMap((task) => task.uris),
      ),
    [tasks],
  );
  const activeHashes = useMemo(
    () =>
      new Set(
        tasks
          .filter(
            (task) =>
              ACTIVE_STATUS.includes(task.status) && Boolean(task.infoHash),
          )
          .map((task) => task.infoHash as string),
      ),
    [tasks],
  );
  return { activeUris, activeHashes };
};
