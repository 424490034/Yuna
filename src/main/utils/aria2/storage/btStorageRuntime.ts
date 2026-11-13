import { Aria2Application } from '../Aria2Application';
import type {
  BtStorageOperationSnapshot,
  CancelBtStorageOperationResponse,
  StartBtStorageRequest,
  StartBtStorageResponse,
} from '../types/btStorage';
import { createBtStorageRecoverer } from '../utils/btStorageRecovery';
import {
  createBtStorageRunner,
  type BtStorageRunnerDeps,
} from '../utils/btStorageRunner';
import { getAria2TorrentStore } from './Aria2TorrentStore';
import {
  closeAria2StorageJournal,
  getAria2StorageJournal,
} from './Aria2StorageJournal';
import type Aria2StorageOperationManager from './Aria2StorageOperationManager';
import {
  disposeAria2StorageOperationManager,
  initAria2StorageOperationManager,
} from './Aria2StorageOperationManager';

/** 默认操作管理器 */
let manager: Aria2StorageOperationManager | null = null;

/** 创建运行时依赖 */
const createDeps = (): BtStorageRunnerDeps => ({
  getClient: () => Aria2Application.engineClient,
  getTorrent: (infoHash, dirs) =>
    getAria2TorrentStore().find(infoHash, dirs),
  journal: getAria2StorageJournal(),
});

/**
 * 获取操作管理器
 * @returns 操作管理器
 */
export const getBtStorageManager = (): Aria2StorageOperationManager => {
  if (!manager) {
    const deps = createDeps();
    manager = initAria2StorageOperationManager({
      runner: createBtStorageRunner(deps),
      recoverer: createBtStorageRecoverer(deps),
    });
  }
  return manager;
};

/**
 * 开始存储操作
 * @param request 操作请求
 * @returns 操作标识
 */
export const startBtStorageRuntime = (
  request: StartBtStorageRequest,
): StartBtStorageResponse => getBtStorageManager().start(request);

/**
 * 查询存储操作
 * @param operationId 操作标识
 * @returns 操作快照
 */
export const getBtStorageRuntime = (
  operationId: string,
): BtStorageOperationSnapshot | undefined =>
  getBtStorageManager().get(operationId);

/**
 * 取消存储操作
 * @param operationId 操作标识
 * @returns 取消结果
 */
export const cancelBtStorageRuntime = (
  operationId: string,
): CancelBtStorageOperationResponse =>
  getBtStorageManager().cancel(operationId);

/**
 * 恢复中断的存储操作
 * @returns 恢复完成 Promise
 */
export const recoverBtStorageRuntime = async (): Promise<void> => {
  await getBtStorageManager().recoverInterrupted();
};

/**
 * 释放存储运行时资源
 */
export const disposeBtStorageRuntime = (): void => {
  disposeAria2StorageOperationManager();
  manager = null;
  closeAria2StorageJournal();
};
