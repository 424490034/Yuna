import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  OPERATOR_PRINCIPAL_ID,
  isUnrestrictedPrincipal,
  type Principal,
} from './principal';

/** 任务归属记录 */
export interface OwnershipRecord {
  /** 任务 GID */
  gid: string;
  /** 归属身份 */
  ownerId: string;
  /** 租户 */
  tenantId: string;
  /** 记录时间 */
  createdAt: number;
}

/** 归属存储文件结构 */
interface OwnershipFile {
  /** 文件版本 */
  version: 1;
  /** 记录列表 */
  records: OwnershipRecord[];
}

/** 任务归属注册表 */
export interface OwnershipRegistry {
  /** 加载持久化归属 */
  load(): void;
  /** 认领单个任务 */
  claim(gid: string, principal: Principal, now?: number): OwnershipRecord;
  /** 批量认领任务 */
  claimMany(
    gids: string[],
    principal: Principal,
    now?: number,
  ): OwnershipRecord[];
  /** 读取任务归属 */
  get(gid: string): OwnershipRecord | null;
  /** 移除任务归属 */
  remove(gid: string): boolean;
  /** 判断身份是否可访问任务 */
  canAccess(principal: Principal, gid: string): boolean;
  /** 过滤可访问任务 */
  filterAccessible<T extends { gid: string }>(
    principal: Principal,
    tasks: T[],
  ): T[];
  /** 列出身份拥有的任务 */
  listByOwner(ownerId: string): OwnershipRecord[];
  /** 归属文件路径 */
  readonly filePath: string;
}

/** 归属存储选项 */
export interface CreateOwnershipRegistryOptions {
  /** 文件路径 */
  filePath: string;
  /** 记录上限 */
  maxRecords?: number;
}

/** 默认记录上限 */
const DEFAULT_MAX_RECORDS = 100000;

/**
 * 判断是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 归一化归属记录
 * @param value 原始值
 * @returns 归属记录或 null
 */
const normalizeRecord = (value: unknown): OwnershipRecord | null => {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.gid !== 'string' ||
    typeof value.ownerId !== 'string' ||
    typeof value.tenantId !== 'string'
  ) {
    return null;
  }
  return {
    gid: value.gid,
    ownerId: value.ownerId,
    tenantId: value.tenantId,
    createdAt:
      typeof value.createdAt === 'number' ? value.createdAt : Date.now(),
  };
};

/**
 * 读取归属文件
 * @param filePath 文件路径
 * @returns 归属记录
 */
const readState = (filePath: string): OwnershipRecord[] => {
  if (!existsSync(filePath)) {
    return [];
  }
  try {
    const stat = lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return [];
    }
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
    if (!isRecord(parsed) || !Array.isArray(parsed.records)) {
      return [];
    }
    return parsed.records
      .map((item) => normalizeRecord(item))
      .filter((item): item is OwnershipRecord => item !== null);
  } catch {
    return [];
  }
};

/**
 * 原子写入归属文件
 * @param filePath 文件路径
 * @param records 归属记录
 */
const writeState = (filePath: string, records: OwnershipRecord[]): void => {
  if (existsSync(filePath) && lstatSync(filePath).isSymbolicLink()) {
    throw new Error('任务归属文件禁止使用符号链接');
  }
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const payload: OwnershipFile = { version: 1, records };
  const temporary = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, {
    mode: 0o600,
  });
  renameSync(temporary, filePath);
};

/**
 * 创建任务归属注册表
 * @param options 选项
 * @returns 归属注册表
 */
export const createOwnershipRegistry = (
  options: CreateOwnershipRegistryOptions,
): OwnershipRegistry => {
  const maxRecords = Math.max(1, options.maxRecords ?? DEFAULT_MAX_RECORDS);
  let records = new Map<string, OwnershipRecord>();

  /** 持久化并裁剪 */
  const persist = (): void => {
    const values = Array.from(records.values()).sort(
      (a, b) => b.createdAt - a.createdAt,
    );
    const kept = values.slice(0, maxRecords);
    records = new Map(kept.map((item) => [item.gid, item]));
    writeState(options.filePath, kept);
  };

  /** 判断是否可访问 */
  const canAccess = (principal: Principal, gid: string): boolean => {
    if (isUnrestrictedPrincipal(principal)) {
      return true;
    }
    const record = records.get(gid);
    if (!record) {
      return false;
    }
    return (
      record.ownerId === principal.id && record.tenantId === principal.tenantId
    );
  };

  return {
    filePath: options.filePath,
    load(): void {
      records = new Map(readState(options.filePath).map((item) => [item.gid, item]));
    },
    claim(gid: string, principal: Principal, now = Date.now()): OwnershipRecord {
      const existing = records.get(gid);
      if (existing) {
        return { ...existing };
      }
      const record: OwnershipRecord = {
        gid,
        ownerId: principal.id,
        tenantId: principal.tenantId,
        createdAt: now,
      };
      records.set(gid, record);
      persist();
      return { ...record };
    },
    claimMany(
      gids: string[],
      principal: Principal,
      now = Date.now(),
    ): OwnershipRecord[] {
      const claimed: OwnershipRecord[] = [];
      for (const gid of gids) {
        if (!gid || records.has(gid)) {
          if (gid && records.has(gid)) {
            claimed.push({ ...(records.get(gid) as OwnershipRecord) });
          }
          continue;
        }
        const record: OwnershipRecord = {
          gid,
          ownerId: principal.id,
          tenantId: principal.tenantId,
          createdAt: now,
        };
        records.set(gid, record);
        claimed.push({ ...record });
      }
      if (claimed.length > 0) {
        persist();
      }
      return claimed;
    },
    get(gid: string): OwnershipRecord | null {
      const record = records.get(gid);
      return record ? { ...record } : null;
    },
    remove(gid: string): boolean {
      if (!records.delete(gid)) {
        return false;
      }
      persist();
      return true;
    },
    canAccess,
    filterAccessible<T extends { gid: string }>(
      principal: Principal,
      tasks: T[],
    ): T[] {
      if (isUnrestrictedPrincipal(principal)) {
        return [...tasks];
      }
      return tasks.filter((task) => canAccess(principal, task.gid));
    },
    listByOwner(ownerId: string): OwnershipRecord[] {
      return Array.from(records.values())
        .filter((item) => item.ownerId === ownerId)
        .map((item) => ({ ...item }));
    },
  };
};

/**
 * 读取历史任务的逻辑归属，未知任务按内置操作员处理
 * @param registry 归属注册表
 * @param gid 任务 GID
 * @returns 归属身份标识
 */
export const resolveOwnerId = (
  registry: OwnershipRegistry,
  gid: string,
): string => registry.get(gid)?.ownerId ?? OPERATOR_PRINCIPAL_ID;
