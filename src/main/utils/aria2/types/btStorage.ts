/** BT 存储操作模式 */
export type BtStorageMode = 'move' | 'locate' | 'recheck';

/** BT 存储操作阶段 */
export type BtStoragePhase =
  | 'prepared'
  | 'checking'
  | 'moving'
  | 'rebinding'
  | 'resuming'
  | 'completed'
  | 'failed'
  | 'cancelling'
  | 'cancelled';

/** BT 存储操作状态 */
export type BtStorageOperationState =
  | 'running'
  | 'success'
  | 'error'
  | 'cancelled';

/** 文件校验结果 */
export interface BtStorageVerification {
  /** 是否完整 */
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
}

/** 文件计划条目 */
export interface BtStoragePlanFile {
  /** 种子文件序号（从 0 开始） */
  index: number;
  /** 任务根内相对路径 */
  relativePath: string;
  /** 源文件绝对路径 */
  source: string;
  /** 目标文件绝对路径 */
  target: string;
  /** 文件字节数 */
  length: number;
  /** 是否选中 */
  selected: boolean;
  /** 是否为填充文件 */
  padding: boolean;
}

/** 存储计划 */
export interface BtStoragePlan {
  /** 操作模式 */
  mode: BtStorageMode;
  /** 源父目录 */
  sourceDir: string;
  /** 目标父目录 */
  targetDir: string;
  /** 原任务根名称 */
  sourceName: string;
  /** 目标任务根名称 */
  targetName: string;
  /** 源任务根路径 */
  sourceRoot: string;
  /** 目标任务根路径 */
  targetRoot: string;
  /** 任务文件计划 */
  files: BtStoragePlanFile[];
  /** 原任务选项 */
  taskOptions: Record<string, string>;
  /** 是否多文件任务 */
  multiFile: boolean;
}

/** 存储操作快照 */
export interface BtStorageOperationSnapshot {
  /** 操作标识 */
  id: string;
  /** 任务 GID */
  taskId: string;
  /** 操作模式 */
  mode: BtStorageMode;
  /** 当前阶段 */
  phase: BtStoragePhase;
  /** 操作状态 */
  state: BtStorageOperationState;
  /** 已校验分片数 */
  checkedPieces: number;
  /** 总分片数 */
  totalPieces: number;
  /** 有效分片数 */
  validPieces: number;
  /** 已搬移文件数 */
  movedFiles: number;
  /** 总搬移文件数 */
  totalFiles: number;
  /** 当前任务根路径 */
  path: string;
  /** 新任务 GID */
  newGid?: string;
  /** 文件校验结果 */
  verification?: BtStorageVerification;
  /** 错误信息 */
  error?: string;
  /** 恢复任务是否失败 */
  resumeFailed?: boolean;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/** 存储操作更新函数 */
export type BtStorageOperationUpdater = (
  patch: Partial<
    Omit<
      BtStorageOperationSnapshot,
      'id' | 'taskId' | 'mode' | 'createdAt'
    >
  >,
) => void;

/** 存储操作执行结果 */
export interface BtStorageRunResult {
  /** 操作后的任务根路径 */
  path: string;
  /** 新任务 GID */
  newGid?: string;
  /** 文件校验结果 */
  verification?: BtStorageVerification;
  /** 恢复任务是否失败 */
  resumeFailed?: boolean;
}

/** 存储操作执行依赖 */
export interface BtStorageRunParams {
  /** 操作请求 */
  request: StartBtStorageRequest;
  /** 取消信号 */
  signal: AbortSignal;
  /** 快照更新函数 */
  update: BtStorageOperationUpdater;
}

/** 存储操作执行器 */
export type BtStorageRunner = (
  params: BtStorageRunParams,
) => Promise<BtStorageRunResult>;

/** 存储操作恢复器 */
export type BtStorageRecoverer = () => Promise<void>;

/** 开始存储操作请求 */
export interface StartBtStorageRequest {
  /** 任务 GID */
  gid: string;
  /** 操作模式 */
  mode: BtStorageMode;
  /** 目标目录 */
  directory?: string;
  /** 目标任务根名称 */
  name?: string;
  /** 操作完成后是否恢复任务 */
  resume?: boolean;
}

/** 开始存储操作响应 */
export interface StartBtStorageResponse {
  /** 操作标识 */
  operationId: string;
}

/** 查询存储操作请求 */
export interface GetBtStorageOperationRequest {
  /** 操作标识 */
  operationId: string;
}

/** 查询存储操作响应 */
export type GetBtStorageOperationResponse = BtStorageOperationSnapshot;

/** 取消存储操作请求 */
export interface CancelBtStorageOperationRequest {
  /** 操作标识 */
  operationId: string;
}

/** 取消存储操作响应 */
export interface CancelBtStorageOperationResponse {
  /** 是否已请求取消 */
  cancelled: boolean;
}

/** 持久化任务文件条目 */
export interface BtStorageJournalFile {
  /** 任务根内相对路径 */
  relativePath: string;
  /** 源文件绝对路径 */
  source: string;
  /** 目标文件绝对路径 */
  target: string;
  /** 是否选中 */
  selected: boolean;
  /** 是否为填充文件 */
  padding: boolean;
}

/** 存储操作 journal 记录 */
export interface BtStorageJournalRecord {
  /** 操作标识 */
  id: string;
  /** 任务 GID */
  taskId: string;
  /** 操作模式 */
  mode: BtStorageMode;
  /** 种子 info hash */
  infoHash: string;
  /** 原任务状态 */
  oldStatus: string;
  /** 源父目录 */
  sourceDir: string;
  /** 目标父目录 */
  targetDir: string;
  /** 原任务根名称 */
  sourceName: string;
  /** 目标任务根名称 */
  targetName: string;
  /** 源任务根路径 */
  sourceRoot: string;
  /** 目标任务根路径 */
  targetRoot: string;
  /** 文件搬移条目 */
  files: BtStorageJournalFile[];
  /** 原任务选项 */
  taskOptions: Record<string, string>;
  /** 当前阶段 */
  phase: BtStoragePhase;
  /** 操作状态 */
  state: BtStorageOperationState;
  /** 新任务 GID */
  newGid: string;
  /** 操作完成后是否恢复任务 */
  resume: boolean;
  /** 文件校验结果 */
  verification?: BtStorageVerification;
  /** 错误信息 */
  error: string;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/** journal 更新字段 */
export type BtStorageJournalPatch = Partial<
  Pick<
    BtStorageJournalRecord,
    | 'phase'
    | 'state'
    | 'newGid'
    | 'verification'
    | 'error'
    | 'updatedAt'
  >
>;
