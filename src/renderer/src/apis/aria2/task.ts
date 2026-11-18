import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type { AddUriTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/addUriTask';
import type { AddTorrentTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/addTorrentTask';
import type { AddMetalinkTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/addMetalinkTask';
import type { PauseTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/pauseTask';
import type { ResumeTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/resumeTask';
import type { RemoveTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/removeTask';
import type { ForcePauseTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/forcePauseTask';
import type { ForceRemoveTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/forceRemoveTask';
import type {
  BatchPauseTaskRequest,
  BatchOperationResult,
} from '../../../../main/utils/nodeServer/server/aria2/task/batchPauseTask';
import type { BatchResumeTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/batchResumeTask';
import type { BatchRemoveTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/batchRemoveTask';
import { RestartTaskRequest } from '../../../../main/utils/nodeServer/server/aria2/task/restartTask';
import type {
  ReAddTaskOverrides,
  ReAddTaskRequest,
  ReAddTaskResponse,
} from '../../../../main/utils/nodeServer/server/aria2/task/reAddTask';
import type {
  StopSeedingRequest,
  StopSeedingResponse,
} from '../../../../main/utils/nodeServer/server/aria2/task/stopSeeding';
import type {
  BatchReAddTaskRequest,
  BatchReAddTaskResponse,
} from '../../../../main/utils/nodeServer/server/aria2/task/batchReAddTask';
import type {
  BatchStopSeedingRequest,
  BatchStopSeedingResponse,
} from '../../../../main/utils/nodeServer/server/aria2/task/batchStopSeeding';
import type {
  OpenTaskFileRequest,
  OpenTaskFileResponse,
} from '../../../../main/utils/nodeServer/server/aria2/task/openTaskFile';
import type {
  MoveTasksRequest,
  MoveTasksResponse,
} from '../../../../main/utils/nodeServer/server/aria2/task/moveTasks';
import type {
  StartBtStorageRequest,
  StartBtStorageResponse,
  GetBtStorageOperationRequest,
  GetBtStorageOperationResponse,
  CancelBtStorageOperationRequest,
  CancelBtStorageOperationResponse,
} from '../../../../main/utils/aria2/types/btStorage';

export type {
  ReAddTaskOverrides,
  ReAddTaskRequest,
  ReAddTaskResponse,
  StopSeedingRequest,
  StopSeedingResponse,
  BatchReAddTaskRequest,
  BatchReAddTaskResponse,
  BatchStopSeedingRequest,
  BatchStopSeedingResponse,
  OpenTaskFileRequest,
  OpenTaskFileResponse,
  MoveTasksRequest,
  MoveTasksResponse,
  StartBtStorageRequest,
  StartBtStorageResponse,
  GetBtStorageOperationRequest,
  GetBtStorageOperationResponse,
  CancelBtStorageOperationRequest,
  CancelBtStorageOperationResponse,
};

// 添加URI任务
export const useAddUriTask = (initConfig: AddUriTaskRequest) =>
  useRequest<string[], AddUriTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2AddUriTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 添加种子任务
export const useAddTorrentTask = (initConfig: AddTorrentTaskRequest) =>
  useRequest<string[], AddTorrentTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2AddTorrentTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 添加Metalink任务
export const useAddMetalinkTask = (initConfig: AddMetalinkTaskRequest) =>
  useRequest<string[], AddMetalinkTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2AddMetalinkTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 暂停任务
export const usePauseTask = (initConfig: PauseTaskRequest) =>
  useRequest<string, PauseTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2PauseTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 恢复任务
export const useResumeTask = (initConfig: ResumeTaskRequest) =>
  useRequest<string, ResumeTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2ResumeTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

export const useRestartTask = (initConfig: RestartTaskRequest) =>
  useRequest<string, RestartTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2RestartTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 移除任务
export const useRemoveTask = (initConfig: RemoveTaskRequest) =>
  useRequest<string, RemoveTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2RemoveTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 强制暂停任务
export const useForcePauseTask = (initConfig: ForcePauseTaskRequest) =>
  useRequest<string, ForcePauseTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2ForcePauseTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 强制移除任务
export const useForceRemoveTask = (initConfig: ForceRemoveTaskRequest) =>
  useRequest<string, ForceRemoveTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2ForceRemoveTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 批量暂停任务
export const useBatchPauseTask = (initConfig: BatchPauseTaskRequest) =>
  useRequest<BatchOperationResult, BatchPauseTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2BatchPauseTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 批量恢复任务
export const useBatchResumeTask = (initConfig: BatchResumeTaskRequest) =>
  useRequest<BatchOperationResult, BatchResumeTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2BatchResumeTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 批量移除任务
export const useBatchRemoveTask = (initConfig: BatchRemoveTaskRequest) =>
  useRequest<BatchOperationResult, BatchRemoveTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2BatchRemoveTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 暂停所有任务
export const usePauseAllTask = () =>
  useRequest<string, null>(
    {
      url: NodeIPCServerUrl.Aria2PauseAllTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 恢复所有任务
export const useResumeAllTask = () =>
  useRequest<string, null>(
    {
      url: NodeIPCServerUrl.Aria2ResumeAllTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 强制暂停所有任务
export const useForcePauseAllTask = () =>
  useRequest<string, null>(
    {
      url: NodeIPCServerUrl.Aria2ForcePauseAllTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 重新添加任务
export const useReAddTask = (initConfig: ReAddTaskRequest) =>
  useRequest<ReAddTaskResponse, ReAddTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2ReAddTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 停止做种
export const useStopSeeding = () =>
  useRequest<StopSeedingResponse, StopSeedingRequest>(
    {
      url: NodeIPCServerUrl.Aria2StopSeeding,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 批量重新添加任务
export const useBatchReAddTask = (initConfig: BatchReAddTaskRequest) =>
  useRequest<BatchReAddTaskResponse, BatchReAddTaskRequest>(
    {
      url: NodeIPCServerUrl.Aria2BatchReAddTask,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 批量停止做种
export const useBatchStopSeeding = (initConfig: BatchStopSeedingRequest) =>
  useRequest<BatchStopSeedingResponse, BatchStopSeedingRequest>(
    {
      url: NodeIPCServerUrl.Aria2BatchStopSeeding,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 批量移动等待队列任务
export const useMoveTasks = (initConfig: MoveTasksRequest) =>
  useRequest<MoveTasksResponse, MoveTasksRequest>(
    {
      url: NodeIPCServerUrl.Aria2MoveTasks,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 打开已完成单文件任务
export const useOpenTaskFile = (initConfig: OpenTaskFileRequest) =>
  useRequest<OpenTaskFileResponse, OpenTaskFileRequest>(
    {
      url: NodeIPCServerUrl.Aria2OpenTaskFile,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 开始 BT 存储操作
export const useStartBtStorage = () =>
  useRequest<StartBtStorageResponse, StartBtStorageRequest>(
    {
      url: NodeIPCServerUrl.Aria2ChangeBtStorage,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 查询 BT 存储操作
export const useGetBtStorageOperation = () =>
  useRequest<GetBtStorageOperationResponse, GetBtStorageOperationRequest>(
    {
      url: NodeIPCServerUrl.Aria2GetBtStorageOperation,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 取消 BT 存储操作
export const useCancelBtStorageOperation = () =>
  useRequest<CancelBtStorageOperationResponse, CancelBtStorageOperationRequest>(
    {
      url: NodeIPCServerUrl.Aria2CancelBtStorageOperation,
      method: 'post',
    },
    {
      manual: true,
    },
  );
