/**
 * resetYunaDirCore — 工作区 .yuna/ 目录备份与清空（纯文件逻辑）
 *
 * 口径：
 * - 只处理传入的目标目录本身，不触碰任何全局存储（设置/会话/工作区/插件等）；
 * - 目录存在时先整体复制为 `<dir>.backup-<时间戳>`，再删除原目录；
 * - 目录不存在时返回 null（无可重置内容，属正常路径）。
 */
import fs from 'node:fs/promises';

/**
 * 备份并清空目标目录
 *
 * @param dataDir 目标目录绝对路径（工作区 .yuna/）
 * @returns 备份目录路径；目标目录不存在时返回 null
 */
export async function backupAndClearYunaDir(dataDir: string): Promise<string | null> {
  const exists = await fs
    .stat(dataDir)
    .then(() => true)
    .catch(() => false);
  if (!exists) {
    return null;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${dataDir}.backup-${stamp}`;
  await fs.cp(dataDir, backupPath, { recursive: true });
  await fs.rm(dataDir, { recursive: true, force: true });
  return backupPath;
}

