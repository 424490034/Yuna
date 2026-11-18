import path from 'node:path';
import { HttpError } from '../errors';
import type { BtStorageJournalRecord, BtStoragePlan } from './types';

/**
 * 清理重新绑定时的旧路径选项
 * @param taskOptions 原任务选项
 * @returns 可复用选项
 */
const stripRebindOptions = (
  taskOptions: Record<string, string>,
): Record<string, string> => {
  const options = { ...taskOptions };
  delete options.gid;
  delete options.dir;
  delete options.pause;
  delete options.out;
  delete options['index-out'];
  delete options['check-integrity'];
  delete options['allow-overwrite'];
  delete options['auto-file-renaming'];
  return options;
};

/**
 * 构建逐文件输出映射
 * @param parentDir 父目录
 * @param files 文件计划
 * @param useTarget 是否使用目标路径
 * @returns index-out 文本
 */
const buildIndexOut = (
  parentDir: string,
  files: BtStoragePlan['files'],
  useTarget: boolean,
): string =>
  files
    .map((file, index) => {
      const value = useTarget ? file.target : file.source;
      return `${index + 1}=${path.relative(parentDir, value)}`;
    })
    .join('\n');

/**
 * 构建重新绑定选项
 * @param plan 存储计划
 * @param taskOptions 原任务选项
 * @returns 引擎选项
 */
export const buildRebindOptions = (
  plan: BtStoragePlan,
  taskOptions: Record<string, string>,
): Record<string, string> => {
  const options = stripRebindOptions(taskOptions);
  options.dir = plan.targetDir;
  options.pause = 'false';
  options['allow-overwrite'] = 'false';
  options['auto-file-renaming'] = 'false';
  options['check-integrity'] = 'true';
  options['index-out'] = buildIndexOut(plan.targetDir, plan.files, true);
  return options;
};

/**
 * 构建恢复源位置的选项
 * @param record 存储 journal 记录
 * @returns 引擎选项
 */
export const buildRestoreOptions = (
  record: BtStorageJournalRecord,
): Record<string, string> => {
  const options = stripRebindOptions(record.taskOptions);
  options.dir = record.sourceDir;
  options.pause = record.resume ? 'false' : 'true';
  options['allow-overwrite'] = 'false';
  options['auto-file-renaming'] = 'false';
  options['check-integrity'] = 'true';
  options['index-out'] = record.files
    .map(
      (file, index) =>
        `${index + 1}=${path.relative(record.sourceDir, file.source)}`,
    )
    .join('\n');
  return options;
};

/**
 * 计算选中文件总字节
 * @param plan 存储计划
 * @returns 字节数
 */
export const selectedBytes = (plan: BtStoragePlan): number =>
  plan.files
    .filter((file) => file.selected && !file.padding)
    .reduce((sum, file) => sum + file.length, 0);

/**
 * 读取选中文件序号，全部选中时返回 undefined
 * @param plan 存储计划
 * @returns 0 基序号或 undefined
 */
export const selectedFileIndexes = (
  plan: BtStoragePlan,
): number[] | undefined => {
  const files = plan.files.filter((file) => file.selected);
  if (files.length === plan.files.length) {
    return undefined;
  }
  if (files.length === 0) {
    throw new HttpError(409, 'STORAGE_NO_SELECTED_FILES', '任务没有选中的文件');
  }
  return files.map((file) => file.index);
};
