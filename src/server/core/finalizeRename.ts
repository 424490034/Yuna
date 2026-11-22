import {
  applyFinalizeRename,
  completeFinalizeJournal,
  type FinalizeJournalStore,
} from '../../main/utils/downloadPlugins/finalizeJournal';
import type { TaskDto } from './types';

/** 终态重命名结果 */
export interface FinalizeRenameResult {
  /** 更新后的任务 */
  task: TaskDto;
  /** 是否实际重命名 */
  applied: boolean;
  /** 未重命名原因 */
  reason?: string;
}

/**
 * 应用 beforeFinalize 返回的文件路径
 * 仅在源文件存在、目标同目录且目标不存在时执行重命名
 * @param task 当前任务
 * @param targetPath 插件目标路径
 * @param journal finalize 日志
 * @returns 重命名结果
 */
export const applyFinalizeRenameToTask = (
  task: TaskDto,
  targetPath: string,
  journal: FinalizeJournalStore,
): FinalizeRenameResult => {
  const sourcePath = task.files[0]?.path ?? '';
  if (!sourcePath || !targetPath || sourcePath === targetPath) {
    return { task, applied: false };
  }
  const result = applyFinalizeRename(journal, {
    gid: task.gid,
    sourcePath,
    targetPath,
  });
  if (!result.applied) {
    return { task, applied: false, reason: result.reason };
  }
  completeFinalizeJournal(journal, task.gid);
  return {
    task: {
      ...task,
      files: task.files.map((file, index) =>
        index === 0 ? { ...file, path: result.filePath } : file,
      ),
    },
    applied: true,
  };
};
