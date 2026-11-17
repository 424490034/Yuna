import { existsSync, renameSync } from 'node:fs';

/** 损坏库隔离结果 */
export interface QuarantineResult {
  /** 隔离目标路径 */
  quarantinedPath: string;
  /** 已移动的文件 */
  files: string[];
}

/** 数据库损坏错误特征 */
const CORRUPTION_PATTERN =
  /(SQLITE_CORRUPT|database disk image is malformed|malformed database|file is not a database|not a database|database corruption)/i;

/**
 * 判断错误信息是否表示数据库损坏
 * @param message 错误信息
 * @returns 是否损坏
 */
export const isDatabaseCorruption = (message: string): boolean =>
  CORRUPTION_PATTERN.test(message);

/**
 * 生成不冲突的隔离路径
 * @param dbFile 数据库路径
 * @param stamp 时间戳
 * @returns 隔离路径
 */
const resolveQuarantinePath = (dbFile: string, stamp: number): string => {
  const base = `${dbFile}.corrupt-${stamp}`;
  if (!existsSync(base) && !existsSync(`${base}-wal`)) {
    return base;
  }
  let index = 1;
  while (existsSync(`${base}-${index}`) || existsSync(`${base}-${index}-wal`)) {
    index += 1;
  }
  return `${base}-${index}`;
};

/**
 * 隔离数据库主文件与 WAL/SHM 文件
 * @param dbFile 数据库路径
 * @param now 当前时间
 * @returns 隔离结果，无文件时返回 null
 */
export const quarantineDatabase = (
  dbFile: string,
  now = Date.now(),
): QuarantineResult | null => {
  const quarantinedPath = resolveQuarantinePath(dbFile, now);
  const files: string[] = [];
  for (const suffix of ['', '-wal', '-shm']) {
    const source = `${dbFile}${suffix}`;
    if (!existsSync(source)) {
      continue;
    }
    const target = `${quarantinedPath}${suffix}`;
    renameSync(source, target);
    files.push(target);
  }
  return files.length > 0 ? { quarantinedPath, files } : null;
};
