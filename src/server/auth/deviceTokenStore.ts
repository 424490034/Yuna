import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** 设备令牌记录 */
export interface DeviceTokenRecord {
  /** 设备标识 */
  id: string;
  /** 设备名称 */
  name: string;
  /** 令牌摘要 */
  tokenHash: string;
  /** 创建时间 */
  createdAt: number;
  /** 最近使用时间 */
  lastUsedAt: number;
  /** 过期时间，空表示长期有效 */
  expiresAt: number | null;
}

/** 设备令牌持久化结构 */
interface DeviceTokenFile {
  /** 文件版本 */
  version: 1;
  /** 记录集合 */
  tokens: DeviceTokenRecord[];
}

/** 签发令牌入参 */
export interface IssueDeviceTokenOptions {
  /** 设备名称 */
  name: string;
  /** 有效期毫秒，空表示长期有效 */
  ttlMs?: number;
  /** 当前时间 */
  now?: number;
}

/** 设备令牌存储 */
export interface DeviceTokenStore {
  /** 加载并清理过期记录 */
  load(): void;
  /** 签发新令牌 */
  issue(options: IssueDeviceTokenOptions): { record: DeviceTokenRecord; token: string };
  /** 校验令牌 */
  verify(token: string): boolean;
  /** 标记令牌已使用 */
  touch(token: string): void;
  /** 撤销令牌 */
  revoke(id: string): boolean;
  /** 列出设备 */
  list(): DeviceTokenRecord[];
}

/** 计算令牌摘要 */
const hashToken = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');

/** 判断普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 规范化设备记录 */
const normalizeRecord = (value: unknown): DeviceTokenRecord | null => {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.tokenHash !== 'string'
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    tokenHash: value.tokenHash,
    createdAt: typeof value.createdAt === 'number' ? value.createdAt : Date.now(),
    lastUsedAt: typeof value.lastUsedAt === 'number' ? value.lastUsedAt : Date.now(),
    expiresAt: typeof value.expiresAt === 'number' ? value.expiresAt : null,
  };
};

/** 读取设备令牌文件 */
const readState = (filePath: string): DeviceTokenRecord[] => {
  if (!existsSync(filePath)) {
    return [];
  }
  try {
    const stat = lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return [];
    }
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!isRecord(parsed) || !Array.isArray(parsed.tokens)) {
      return [];
    }
    return parsed.tokens
      .map((item) => normalizeRecord(item))
      .filter((item): item is DeviceTokenRecord => item !== null);
  } catch {
    return [];
  }
};

/** 原子写入设备令牌文件 */
const writeState = (filePath: string, tokens: DeviceTokenRecord[]): void => {
  if (existsSync(filePath) && lstatSync(filePath).isSymbolicLink()) {
    throw new Error('设备令牌文件禁止使用符号链接');
  }
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const payload: DeviceTokenFile = { version: 1, tokens };
  const temporary = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, filePath);
};

/**
 * 创建设备令牌存储
 * @param filePath 持久化文件
 * @returns 设备令牌存储
 */
export const createDeviceTokenStore = (filePath: string): DeviceTokenStore => {
  let records: DeviceTokenRecord[] = [];

  /** 按摘要查找 */
  const findByToken = (token: string): DeviceTokenRecord | undefined => {
    const hash = hashToken(token);
    return records.find((item) => item.tokenHash === hash);
  };

  return {
    load(): void {
      const now = Date.now();
      records = readState(filePath).filter(
        (item) => item.expiresAt === null || item.expiresAt > now,
      );
      writeState(filePath, records);
    },
    issue(options: IssueDeviceTokenOptions): { record: DeviceTokenRecord; token: string } {
      const now = options.now ?? Date.now();
      const token = randomBytes(32).toString('base64url');
      const record: DeviceTokenRecord = {
        id: randomUUID(),
        name: options.name.trim() || 'device',
        tokenHash: hashToken(token),
        createdAt: now,
        lastUsedAt: now,
        expiresAt:
          typeof options.ttlMs === 'number' && options.ttlMs > 0
            ? now + options.ttlMs
            : null,
      };
      records = [...records, record];
      writeState(filePath, records);
      return { record, token };
    },
    verify(token: string): boolean {
      if (!token) {
        return false;
      }
      const record = findByToken(token);
      if (!record) {
        return false;
      }
      if (record.expiresAt !== null && record.expiresAt <= Date.now()) {
        records = records.filter((item) => item.id !== record.id);
        writeState(filePath, records);
        return false;
      }
      return true;
    },
    touch(token: string): void {
      const record = findByToken(token);
      if (!record) {
        return;
      }
      record.lastUsedAt = Date.now();
      writeState(filePath, records);
    },
    revoke(id: string): boolean {
      const next = records.filter((item) => item.id !== id);
      if (next.length === records.length) {
        return false;
      }
      records = next;
      writeState(filePath, records);
      return true;
    },
    list(): DeviceTokenRecord[] {
      return records.map((item) => ({ ...item }));
    },
  };
};
