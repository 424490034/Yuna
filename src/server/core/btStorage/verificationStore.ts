import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { logWarn } from '../../logger';
import type {
  BtTaskVerificationRecord,
  TaskVerificationStore,
} from './types';

/** 校验结果文件版本 */
const STORE_VERSION = 1;

/** 校验结果文件结构 */
interface VerificationFile {
  /** 文件版本 */
  version: number;
  /** 按任务保存的记录 */
  records: Record<string, BtTaskVerificationRecord>;
}

/** 校验结果存储选项 */
export interface TaskVerificationStoreOptions {
  /** 结果文件路径 */
  filePath: string;
}

/**
 * 判断值是否为普通对象
 * @param value 原始值
 * @returns 是否为普通对象
 */
const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * 读取字符串数组
 * @param value 原始值
 * @returns 字符串数组
 */
const readStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

/**
 * 规范化校验记录
 * @param value 原始值
 * @returns 校验记录或 null
 */
const normalizeRecord = (
  value: unknown,
): BtTaskVerificationRecord | null => {
  if (!isPlainRecord(value)) {
    return null;
  }
  if (typeof value.gid !== 'string' || !value.gid) {
    return null;
  }
  const state =
    value.state === 'success' ||
    value.state === 'cancelled' ||
    value.state === 'error'
      ? value.state
      : 'error';
  const numberValue = (input: unknown): number =>
    typeof input === 'number' && Number.isFinite(input) ? input : 0;
  return {
    gid: value.gid,
    state,
    complete: value.complete === true,
    checkedPieces: numberValue(value.checkedPieces),
    totalPieces: numberValue(value.totalPieces),
    validPieces: numberValue(value.validPieces),
    missingFiles: readStringArray(value.missingFiles),
    invalidFiles: readStringArray(value.invalidFiles),
    error: typeof value.error === 'string' ? value.error : '',
    verifiedAt: numberValue(value.verifiedAt),
  };
};

/**
 * 创建持久化 BT 校验结果存储
 * 文件原子写入，损坏时降级为空存储
 * @param options 存储选项
 * @returns 校验结果存储
 */
export const createTaskVerificationStore = (
  options: TaskVerificationStoreOptions,
): TaskVerificationStore => {
  const filePath = path.resolve(options.filePath);
  let records = new Map<string, BtTaskVerificationRecord>();

  /** 从磁盘读取记录 */
  const load = (): void => {
    records = new Map();
    if (!existsSync(filePath)) {
      return;
    }
    try {
      const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
      if (!isPlainRecord(parsed) || !isPlainRecord(parsed.records)) {
        return;
      }
      Object.values(parsed.records).forEach((item) => {
        const record = normalizeRecord(item);
        if (record) {
          records.set(record.gid, record);
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`读取 BT 校验结果失败：${message}`);
    }
  };

  /** 原子写入记录 */
  const persist = (): void => {
    const directory = path.dirname(filePath);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const payload: VerificationFile = {
      version: STORE_VERSION,
      records: Object.fromEntries(records),
    };
    const temporary = path.join(
      directory,
      `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
    );
    try {
      writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, {
        mode: 0o600,
      });
      renameSync(temporary, filePath);
    } catch (error) {
      rmSync(temporary, { force: true });
      throw error;
    }
  };

  load();

  return {
    save(record: BtTaskVerificationRecord): void {
      records.set(record.gid, { ...record });
      persist();
    },
    get(gid: string): BtTaskVerificationRecord | undefined {
      const record = records.get(gid);
      return record ? { ...record } : undefined;
    },
  };
};
