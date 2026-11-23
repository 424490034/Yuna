import type {
  BtStorageJournalFile,
  BtStorageJournalRecord,
  BtStorageMode,
  BtStorageOperationSnapshot,
  BtStoragePhase,
  BtStoragePlan,
  BtStoragePlanFile,
  BtStorageVerification,
} from '../../../main/utils/aria2/types/btStorage';
import type { Aria2TaskRaw } from '../taskMapper';

export type {
  BtStorageJournalFile,
  BtStorageJournalRecord,
  BtStorageMode,
  BtStorageOperationSnapshot,
  BtStoragePhase,
  BtStoragePlan,
  BtStoragePlanFile,
  BtStorageVerification,
};

/** 存储操作状态 */
export type StorageOperationState =
  BtStorageOperationSnapshot['state'];

/** 持久化 BT 校验结果 */
export interface BtTaskVerificationRecord {
  /** 任务 GID */
  gid: string;
  /** 校验结束时任务状态 */
  state: 'success' | 'error' | 'cancelled';
  /** 文件是否完整 */
  complete: boolean;
  /** 已校验分片数 */
  checkedPieces: number;
  /** 总分片数 */
  totalPieces: number;
  /** 有效分片数 */
  validPieces: number;
  /** 缺失文件示例 */
  missingFiles: string[];
  /** 损坏文件示例 */
  invalidFiles: string[];
  /** 失败原因 */
  error: string;
  /** 校验完成时间 */
  verifiedAt: number;
}

/** BT 校验结果存储 */
export interface TaskVerificationStore {
  /** 写入或覆盖任务校验结果 */
  save(record: BtTaskVerificationRecord): void;
  /** 读取任务最近一次校验结果 */
  get(gid: string): BtTaskVerificationRecord | undefined;
}

/** 开始存储操作入参 */
export interface StartStorageInput {
  /** 任务 GID */
  gid: string;
  /** 操作模式 */
  mode: BtStorageMode;
  /** 目标目录，move/locate 必填 */
  directory?: string;
  /** 目标任务根名称 */
  name?: string;
  /** 操作完成后是否恢复任务 */
  resume?: boolean;
}

/** 开始存储操作结果 */
export interface StartStorageResponse {
  /** 操作标识 */
  operationId: string;
  /** 初始快照 */
  operation: BtStorageOperationSnapshot;
}

/** 存储操作执行结果 */
export interface StorageRunResult {
  /** 操作后的任务根路径 */
  path: string;
  /** 新任务 GID */
  newGid?: string;
  /** 文件校验结果 */
  verification?: BtStorageVerification;
  /** 恢复任务是否失败 */
  resumeFailed?: boolean;
}

/** 存储操作引擎适配接口 */
export interface StorageEngineClient {
  /** 读取任务详情 */
  getTask(gid: string, keys?: string[]): Promise<Aria2TaskRaw>;
  /** 读取任务选项 */
  getOptions(gid: string): Promise<Record<string, string>>;
  /** 读取活动任务 */
  listActive(): Promise<Aria2TaskRaw[]>;
  /** 读取等待任务 */
  listWaiting(): Promise<Aria2TaskRaw[]>;
  /** 强制暂停任务 */
  pause(gid: string): Promise<void>;
  /** 恢复任务 */
  resume(gid: string): Promise<void>;
  /** 移除活动或等待任务 */
  remove(gid: string): Promise<void>;
  /** 强制移除任务 */
  forceRemove(gid: string): Promise<void>;
  /** 删除已停止任务记录 */
  removeResult(gid: string): Promise<void>;
  /** 添加种子任务 */
  addTorrent(
    torrent: string,
    options: Record<string, string>,
  ): Promise<string>;
}

/** 存储操作依赖 */
export interface StorageOperationDeps {
  /** 引擎适配 */
  engine: StorageEngineClient;
  /** 种子存储 */
  torrentStore: {
    /** 按 info hash 读取种子字节 */
    findBytes(infoHash: string): Buffer | null;
  };
  /** 存储 journal */
  journal: StorageJournal;
}

/** 存储 journal 更新字段 */
export type StorageJournalPatch = Partial<
  Pick<
    BtStorageJournalRecord,
    'phase' | 'state' | 'newGid' | 'verification' | 'error' | 'updatedAt'
  >
>;

/** 存储 journal 接口 */
export interface StorageJournal {
  /** 新增或覆盖记录 */
  create(record: BtStorageJournalRecord): void;
  /** 更新记录 */
  update(id: string, patch: StorageJournalPatch): void;
  /** 读取记录 */
  get(id: string): BtStorageJournalRecord | undefined;
  /** 列出运行中的记录 */
  listRunning(): BtStorageJournalRecord[];
  /** 删除记录 */
  remove(id: string): void;
  /** 清理终态超期记录 */
  cleanup(maxAgeMs?: number): void;
}

/** 任务存储服务接口 */
export interface StorageService {
  /** 开始存储操作 */
  start(input: StartStorageInput): Promise<StartStorageResponse>;
  /** 查询操作快照 */
  get(gid: string, operationId: string): BtStorageOperationSnapshot | undefined;
  /** 取消操作 */
  cancel(gid: string, operationId: string): boolean;
  /** 读取任务最近一次校验结果 */
  getVerification(gid: string): BtTaskVerificationRecord | undefined;
  /** 恢复中断操作 */
  recoverInterrupted(): Promise<void>;
  /** 释放资源 */
  dispose(): void;
}
