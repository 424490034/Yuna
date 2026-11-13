import fsp from 'node:fs/promises';
import path from 'node:path';
import type { DownloadPluginInstallRecord } from './externalTypes';

/** 判断路径是否位于根目录内 */
export const isInside = (root: string, target: string): boolean => {
  const base = path.resolve(root);
  const resolved = path.resolve(target);
  return resolved === base || resolved.startsWith(`${base}${path.sep}`);
};

/** 判断路径是否存在 */
export const pathExists = async (target: string): Promise<boolean> => {
  try {
    await fsp.access(target);
    return true;
  } catch {
    return false;
  }
};

/** 构建插件包目标目录 */
export const resolveTargetDir = (
  packageRoot: string,
  id: string,
  version: string,
): string => path.join(packageRoot, id, version);

/** 确认安装记录目录合法 */
export const assertRecordDir = (
  packageRoot: string,
  record: DownloadPluginInstallRecord,
): void => {
  if (!isInside(packageRoot, record.packageDir)) {
    throw new Error(`安装记录目录越界：${record.id}`);
  }
};
