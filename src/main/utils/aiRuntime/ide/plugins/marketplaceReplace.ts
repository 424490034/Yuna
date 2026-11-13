/**
 * marketplaceReplace — 插件/市场目录的原子替换。
 *
 * 新副本先复制到目标同级的临时目录，旧目录改名备份后再把新目录切到目标位；
 * 任一步失败都会回滚旧目录，新目录已就位后旧副本删除失败只残留磁盘占用。
 */
import fs from 'node:fs';
import path from 'node:path';

import { replacePathAtomicallySync } from '../../core/atomicFile';
import { safeRemove } from './pluginFs';

/** 读取错误码（非对象或无 code 时返回 undefined） */
function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/** 生成同级的临时替换路径后缀 */
function replaceSuffix(): string {
  return `${process.pid}.${Date.now()}`;
}

/** 复制路径并替换目标（目录复制时剔除 .git；先落临时目录再原子切换） */
export function copyPathReplacing(sourcePath: string, targetPath: string): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const stats = fs.statSync(sourcePath);
  const suffix = replaceSuffix();
  const stagingPath = `${targetPath}.${suffix}.staging`;
  if (stats.isDirectory()) {
    const previousPath = `${targetPath}.${suffix}.previous`;
    safeRemove(stagingPath);
    try {
      // info 新副本先落临时目录：复制失败不会破坏正在使用的旧目录
      fs.cpSync(sourcePath, stagingPath, {
        recursive: true,
        filter: (src) => path.basename(src) !== '.git',
      });
      let movedAside = false;
      try {
        // info 旧目录先改名备份：Windows 目标被占用时同样走有界重试
        replacePathAtomicallySync(targetPath, previousPath);
        movedAside = true;
      } catch (error) {
        if (errorCodeOf(error) !== 'ENOENT') {
          throw error;
        }
      }
      try {
        replacePathAtomicallySync(stagingPath, targetPath);
      } catch (error) {
        if (movedAside) {
          try {
            replacePathAtomicallySync(previousPath, targetPath);
          } catch (rollbackError) {
            throw new Error(
              `Failed to replace ${targetPath} and restore the previous copy: ${String(rollbackError)}`,
              { cause: error },
            );
          }
        }
        throw error;
      }
      if (movedAside) {
        // info 新目录已就位：旧目录删除失败只残留磁盘占用
        safeRemove(previousPath);
      }
      return;
    } catch (error) {
      safeRemove(stagingPath);
      throw error;
    }
  }
  try {
    fs.copyFileSync(sourcePath, stagingPath);
    replacePathAtomicallySync(stagingPath, targetPath);
  } catch (error) {
    safeRemove(stagingPath);
    throw error;
  }
}
