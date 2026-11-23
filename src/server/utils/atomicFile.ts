import path from 'node:path';
import fs from 'node:fs/promises';

/** POSIX 文件权限 */
export const FILE_MODE = 0o600;

/**
 * 原子写入文件：先写临时文件，再替换目标文件
 * @param filePath 目标文件
 * @param payload 文件内容
 * @param mode 文件权限
 */
export const writeFileAtomically = async (
  filePath: string,
  payload: string,
  mode = FILE_MODE,
): Promise<void> => {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const tempPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  );

  try {
    await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode });
    if (process.platform !== 'win32') {
      try {
        await fs.chmod(tempPath, mode);
      } catch {
        /* 权限收紧失败不阻断写入 */
      }
    }
    await fs.rename(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
};
