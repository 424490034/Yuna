import { randomUUID } from 'node:crypto';
import {
  directoriesOverlap,
  outputPathIdentity,
} from './outputPathIdentity';

/** BT 输出预留 */
export interface BtOutputReservation {
  /** 预留标识 */
  id: string;
  /** 关联任务 GID，创建前使用 pending 标识 */
  gid: string;
  /** 最终输出路径 */
  finalPath: string;
  /** 种子 info hash */
  infoHash: string;
  /** 是否多文件任务 */
  multiFile: boolean;
  /** 创建时间 */
  createdAt: number;
}

/** 输出预留输入 */
export interface ReserveBtOutputInput {
  /** 关联任务 GID */
  gid: string;
  /** 最终输出路径 */
  finalPath: string;
  /** 种子 info hash */
  infoHash: string;
  /** 是否多文件任务 */
  multiFile: boolean;
  /** 当前时间 */
  now?: number;
}

/** 目录准入条目 */
interface OutputAdmissionEntry {
  /** 准入根目录 */
  roots: string[];
  /** 释放信号 */
  settled: Promise<void>;
}

/** 已持有的输出预留 */
const reservations = new Map<string, BtOutputReservation>();

/** 正在进行的目录准入 */
const outputAdmissions = new Set<OutputAdmissionEntry>();

/**
 * 判断输出路径是否与已有预留重叠
 * @param targets 目标路径列表
 * @param excludeId 排除的预留标识
 * @returns 是否重叠
 */
export const hasReservedOutputOverlap = (
  targets: readonly string[],
  excludeId?: string,
): boolean => {
  const requested = targets.map(outputPathIdentity);
  return [...reservations.values()].some((reservation) => {
    if (reservation.id === excludeId) {
      return false;
    }
    const owned = outputPathIdentity(reservation.finalPath);
    return requested.some(
      (candidate) =>
        directoriesOverlap(owned, candidate) ||
        directoriesOverlap(candidate, owned),
    );
  });
};

/**
 * 预留 BT 输出
 * @param input 预留输入
 * @returns 预留标识
 */
export const reserveBtOutput = (input: ReserveBtOutputInput): string => {
  const id = randomUUID();
  reservations.set(id, {
    id,
    gid: input.gid,
    finalPath: input.finalPath,
    infoHash: input.infoHash,
    multiFile: input.multiFile,
    createdAt: input.now ?? Date.now(),
  });
  return id;
};

/**
 * 将预留绑定到真实任务 GID
 * @param id 预留标识
 * @param gid 任务 GID
 */
export const attachBtOutputGid = (id: string, gid: string): void => {
  const reservation = reservations.get(id);
  if (reservation) {
    reservation.gid = gid;
  }
};

/**
 * 释放预留
 * @param id 预留标识
 * @returns 是否释放成功
 */
export const releaseBtOutputReservation = (id: string): boolean =>
  reservations.delete(id);

/**
 * 按任务 GID 释放预留
 * @param gid 任务 GID
 */
export const releaseBtOutputReservationsByGid = (gid: string): void => {
  for (const [id, reservation] of reservations) {
    if (reservation.gid === gid) {
      reservations.delete(id);
    }
  }
};

/**
 * 释放已不存在任务的预留
 * 防止任务完成后预留长期占用目标路径
 * @param liveGids 当前存活任务 GID 集合
 */
export const releaseMissingBtOutputReservations = (
  liveGids: ReadonlySet<string>,
): void => {
  for (const [id, reservation] of reservations) {
    if (
      !reservation.gid.startsWith('pending:') &&
      !liveGids.has(reservation.gid)
    ) {
      reservations.delete(id);
    }
  }
};

/**
 * 获取当前预留快照
 * @returns 预留列表
 */
export const getBtOutputReservations = (): BtOutputReservation[] =>
  [...reservations.values()].map((reservation) => ({ ...reservation }));

/**
 * 清空全部预留
 * 仅用于测试与运行时重置
 */
export const clearBtOutputReservations = (): void => {
  reservations.clear();
};

/**
 * 以目录重叠为粒度串行执行输出操作
 * 同时到达的 A→B 与 B→A 操作按注册顺序排队，避免锁顺序死锁
 * @param saveDirs 目标目录列表
 * @param operation 操作函数
 * @returns 操作结果
 */
export const withBtOutputAdmission = async <T>(
  saveDirs: readonly string[],
  operation: () => Promise<T>,
): Promise<T> => {
  const roots = [...new Set(saveDirs.filter(Boolean).map(outputPathIdentity))];
  const predecessors = [...outputAdmissions].filter((entry) =>
    roots.some((root) =>
      entry.roots.some((other) => directoriesOverlap(root, other)),
    ),
  );
  let release!: () => void;
  const entry: OutputAdmissionEntry = {
    roots,
    settled: new Promise<void>((resolve) => {
      release = resolve;
    }),
  };
  // 先同步登记再等待，保证任意交错顺序都只依赖更早的准入
  outputAdmissions.add(entry);
  try {
    await Promise.all(predecessors.map((previous) => previous.settled));
    return await operation();
  } finally {
    outputAdmissions.delete(entry);
    release();
  }
};
