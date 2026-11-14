import path from 'node:path';
import fs from 'node:fs/promises';
import type { HistoryPersistence, HistoryRecord } from '../core/history';
import type { TaskDto } from '../core/types';
import { writeFileAtomically } from '../utils/atomicFile';

/** 历史文件版本 */
const HISTORY_VERSION = 1;

/**
 * 判断值是否为普通对象
 * @param value 待判断值
 * @returns 是否对象
 */
const isObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

/**
 * 判断值是否为任务快照
 * @param value 待判断值
 * @returns 是否任务快照
 */
const isTaskDto = (value: unknown): value is TaskDto => {
  if (!isObject(value)) {
    return false;
  }
  return (
    typeof value.gid === 'string' &&
    value.gid.length > 0 &&
    typeof value.status === 'string' &&
    typeof value.name === 'string' &&
    typeof value.dir === 'string' &&
    typeof value.totalLength === 'number' &&
    typeof value.completedLength === 'number' &&
    typeof value.downloadSpeed === 'number' &&
    typeof value.uploadSpeed === 'number' &&
    typeof value.connections === 'number' &&
    typeof value.isBt === 'boolean' &&
    typeof value.errorCode === 'string' &&
    typeof value.errorMessage === 'string' &&
    Array.isArray(value.files)
  );
};

/**
 * 判断值是否为历史记录
 * @param value 待判断值
 * @returns 是否历史记录
 */
const isHistoryRecord = (value: unknown): value is HistoryRecord => {
  if (!isObject(value)) {
    return false;
  }
  return (
    isTaskDto(value.task) &&
    typeof value.recordedAt === 'number' &&
    Number.isFinite(value.recordedAt) &&
    value.recordedAt > 0
  );
};

/**
 * 解析历史文件内容，非法内容返回空列表
 * @param raw 原始 JSON 文本
 * @param maxRecords 最大保留条数
 * @returns 历史记录
 */
const parseHistory = (raw: string, maxRecords: number): HistoryRecord[] => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || parsed.version !== HISTORY_VERSION || !Array.isArray(parsed.tasks)) {
      return [];
    }
    return parsed.tasks.filter(isHistoryRecord).slice(0, Math.max(1, maxRecords));
  } catch {
    return [];
  }
};

/** 基于 JSON 文件的历史存储 */
export class FileHistoryStore implements HistoryPersistence {
  /** 历史文件绝对路径 */
  private readonly filePath: string;
  /** 最大保留条数 */
  private readonly maxRecords: number;

  constructor(filePath: string, maxRecords: number) {
    this.filePath = path.resolve(filePath);
    this.maxRecords = Math.max(1, maxRecords);
  }

  /**
   * 读取历史记录
   * @returns 历史记录
   */
  async read(): Promise<HistoryRecord[]> {
    let raw: string;
    try {
      raw = await fs.readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
    return parseHistory(raw, this.maxRecords);
  }

  /**
   * 写入历史记录
   * @param records 历史记录
   */
  async write(records: HistoryRecord[]): Promise<void> {
    const payload = `${JSON.stringify(
      {
        version: HISTORY_VERSION,
        tasks: records.slice(0, this.maxRecords),
      },
      null,
      2,
    )}\n`;
    await writeFileAtomically(this.filePath, payload);
  }

  /**
   * 删除单条历史记录
   * @param gid 任务 GID
   */
  async remove(gid: string): Promise<void> {
    const records = await this.read();
    const next = records.filter((record) => record.task.gid !== gid);
    if (next.length === records.length) {
      return;
    }
    await this.write(next);
  }

  /**
   * 清空历史记录
   */
  async clear(): Promise<void> {
    await fs.rm(this.filePath, { force: true });
  }
}

/**
 * 创建历史存储
 * @param filePath 历史文件路径
 * @param maxRecords 最大保留条数
 * @returns 历史存储
 */
export const createHistoryStore = (
  filePath: string,
  maxRecords: number,
): FileHistoryStore => {
  return new FileHistoryStore(filePath, maxRecords);
};
