import { readFile, stat } from 'node:fs/promises';
import {
  deserializeGeoIpDatabase,
  serializeGeoIpDatabase,
} from '../../../main/utils/aria2/geoip/parser';
import type { GeoIpDatabase } from '../../../main/utils/aria2/geoip/types';
import { writeFileAtomically } from '../../utils/atomicFile';

/** 本地数据库加载结果 */
export interface LoadedGeoIpDatabase {
  /** 已解析数据库，失败时为 null */
  database: GeoIpDatabase | null;
  /** 文件体积 */
  sizeBytes: number;
  /** 失败原因 */
  error: string;
}

/**
 * 描述本地数据库加载失败原因
 * @param error 原始异常
 * @returns 可读错误
 */
const describeLoadError = (error: unknown): string => {
  if (
    error &&
    typeof error === 'object' &&
    (error as { code?: string }).code === 'ENOENT'
  ) {
    return '本地 GeoIP 数据库不存在';
  }
  return `本地 GeoIP 数据库不可用：${
    error instanceof Error ? error.message : String(error)
  }`;
};

/**
 * 从磁盘加载数据库
 * 缺失或损坏均返回 null，由调用方保持未加载状态
 * @param dbPath 数据库路径
 * @returns 加载结果
 */
export const loadGeoIpDatabase = async (
  dbPath: string,
): Promise<LoadedGeoIpDatabase> => {
  try {
    const text = await readFile(dbPath, 'utf8');
    const database = deserializeGeoIpDatabase(text);
    if (!database) {
      throw new Error('本地数据库格式无效');
    }
    const fileStat = await stat(dbPath);
    return { database, sizeBytes: fileStat.size, error: '' };
  } catch (error) {
    return {
      database: null,
      sizeBytes: 0,
      error: describeLoadError(error),
    };
  }
};

/**
 * 原子写入数据库
 * @param dbPath 数据库路径
 * @param database 数据库
 */
export const persistGeoIpDatabase = async (
  dbPath: string,
  database: GeoIpDatabase,
): Promise<void> => {
  await writeFileAtomically(dbPath, serializeGeoIpDatabase(database));
};
