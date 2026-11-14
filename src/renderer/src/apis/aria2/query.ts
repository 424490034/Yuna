import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type {
  GetActiveTaskListRequest,
  TaskInfo,
} from '../../../../main/utils/nodeServer/server/aria2/query/getActiveTaskList';
import type { GetWaitingTaskListRequest } from '../../../../main/utils/nodeServer/server/aria2/query/getWaitingTaskList';
import type { GetStoppedTaskListRequest } from '../../../../main/utils/nodeServer/server/aria2/query/getStoppedTaskList';
import type {
  GetTaskStatusRequest,
  TaskStatus,
} from '../../../../main/utils/nodeServer/server/aria2/query/getTaskStatus';
import type {
  GetTaskFilesRequest,
  FileInfo,
} from '../../../../main/utils/nodeServer/server/aria2/query/getTaskFiles';
import type {
  GetTaskUrisRequest,
  UriInfo,
} from '../../../../main/utils/nodeServer/server/aria2/query/getTaskUris';
import type {
  GetTaskOptionsRequest,
  TaskOptions,
} from '../../../../main/utils/nodeServer/server/aria2/query/getTaskOptions';
import type {
  GetTaskPeersRequest,
  PeerInfo,
} from '../../../../main/utils/nodeServer/server/aria2/query/getTaskPeers';
import type {
  LookupPeerGeoRequest,
  LookupPeerGeoResponse,
} from '../../../../main/utils/nodeServer/server/aria2/query/lookupPeerGeo';
import type {
  GetTaskServersRequest,
  ServerInfo,
} from '../../../../main/utils/nodeServer/server/aria2/query/getTaskServers';
import type { ChangeTaskPositionRequest } from '../../../../main/utils/nodeServer/server/aria2/query/changeTaskPosition';
import type { ChangeTaskUriRequest } from '../../../../main/utils/nodeServer/server/aria2/query/changeTaskUri';
import type {
  ChangeTaskTrackersRequest,
  ChangeTaskTrackersResponse,
} from '../../../../main/utils/nodeServer/server/aria2/query/changeTaskTrackers';
import type { ChangeTaskOptionsRequest } from '../../../../main/utils/nodeServer/server/aria2/query/changeTaskOptions';
import type { RemoveTaskResultRequest } from '../../../../main/utils/nodeServer/server/aria2/query/removeTaskResult';
import type {
  CheckTaskFileExistsRequest,
  CheckTaskFileExistsResponse,
} from '../../../../main/utils/nodeServer/server/aria2/query/checkTaskFileExists';
import type {
  GetTaskMagnetRequest,
  GetTaskMagnetResponse,
} from '../../../../main/utils/nodeServer/server/aria2/query/getTaskMagnet';
import type {
  GetTaskRequestPrefillRequest,
  TaskRequestPrefill,
} from '../../../../main/utils/nodeServer/server/aria2/query/getTaskRequestPrefill';

// 导出类型定义供外部使用
export type {
  TaskInfo,
  TaskStatus,
  FileInfo,
  UriInfo,
  TaskOptions,
  PeerInfo,
  ServerInfo,
  LookupPeerGeoRequest,
  LookupPeerGeoResponse,
  CheckTaskFileExistsRequest,
  CheckTaskFileExistsResponse,
  GetTaskMagnetRequest,
  GetTaskMagnetResponse,
  GetTaskRequestPrefillRequest,
  TaskRequestPrefill,
};

// 获取任务状态
export const useGetTaskStatus = (initConfig: GetTaskStatusRequest) =>
  useRequest<TaskStatus, GetTaskStatusRequest>(
    {
      url: NodeIPCServerUrl.Aria2GetTaskStatus,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 获取活动任务列表
export const useGetActiveTaskList = (initConfig: GetActiveTaskListRequest) =>
  useRequest<TaskInfo[], GetActiveTaskListRequest>({
    url: NodeIPCServerUrl.Aria2GetActiveTaskList,
    method: 'post',
    data: initConfig,
  });

// 获取等待任务列表
export const useGetWaitingTaskList = (initConfig: GetWaitingTaskListRequest) =>
  useRequest<TaskInfo[], GetWaitingTaskListRequest>({
    url: NodeIPCServerUrl.Aria2GetWaitingTaskList,
    method: 'post',
    data: initConfig,
  });

// 获取已停止任务列表
export const useGetStoppedTaskList = (initConfig: GetStoppedTaskListRequest) =>
  useRequest<TaskInfo[], GetStoppedTaskListRequest>({
    url: NodeIPCServerUrl.Aria2GetStoppedTaskList,
    method: 'post',
    data: initConfig,
  });

// 获取任务文件
export const useGetTaskFiles = (initConfig: GetTaskFilesRequest) =>
  useRequest<FileInfo[], GetTaskFilesRequest>(
    {
      url: NodeIPCServerUrl.Aria2GetTaskFiles,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 获取任务URI
export const useGetTaskUris = (initConfig: GetTaskUrisRequest) =>
  useRequest<UriInfo[][], GetTaskUrisRequest>(
    {
      url: NodeIPCServerUrl.Aria2GetTaskUris,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 获取任务选项
export const useGetTaskOptions = (initConfig: GetTaskOptionsRequest) =>
  useRequest<TaskOptions, GetTaskOptionsRequest>(
    {
      url: NodeIPCServerUrl.Aria2GetTaskOptions,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 获取任务对等节点
export const useGetTaskPeers = (initConfig: GetTaskPeersRequest) =>
  useRequest<PeerInfo[], GetTaskPeersRequest>(
    {
      url: NodeIPCServerUrl.Aria2GetTaskPeers,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 查询节点地理位置
export const useLookupPeerGeo = () =>
  useRequest<LookupPeerGeoResponse, LookupPeerGeoRequest>(
    {
      url: NodeIPCServerUrl.Aria2LookupPeerGeo,
      method: 'post',
      data: { ips: [] },
    },
    { manual: true },
  );

// 获取任务服务器
export const useGetTaskServers = (initConfig: GetTaskServersRequest) =>
  useRequest<ServerInfo[], GetTaskServersRequest>(
    {
      url: NodeIPCServerUrl.Aria2GetTaskServers,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 更改任务位置
export const useChangeTaskPosition = (initConfig: ChangeTaskPositionRequest) =>
  useRequest<number, ChangeTaskPositionRequest>(
    {
      url: NodeIPCServerUrl.Aria2ChangeTaskPosition,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// 更改任务URI
export const useChangeTaskUri = (initConfig: ChangeTaskUriRequest) =>
  useRequest<[number, number], ChangeTaskUriRequest>({
    url: NodeIPCServerUrl.Aria2ChangeTaskUri,
    method: 'post',
    data: initConfig,
  });

// 更改任务选项
// 修改任务 Tracker
export const useChangeTaskTrackers = () =>
  useRequest<ChangeTaskTrackersResponse, ChangeTaskTrackersRequest>(
    {
      url: NodeIPCServerUrl.Aria2ChangeTaskTrackers,
      method: 'post',
      data: { gid: '', trackers: [] },
    },
    { manual: true },
  );

export const useChangeTaskOptions = (
  initConfig: ChangeTaskOptionsRequest,
  manual = false,
) =>
  useRequest<string, ChangeTaskOptionsRequest>(
    {
      url: NodeIPCServerUrl.Aria2ChangeTaskOptions,
      method: 'post',
      data: initConfig,
    },
    { manual },
  );

// 清除任务结果
export const usePurgeTaskResult = (manual = false) =>
  useRequest<string, null>(
    {
      url: NodeIPCServerUrl.Aria2PurgeTaskResult,
      method: 'post',
    },
    { manual },
  );

// 移除任务结果
export const useRemoveTaskResult = (initConfig: RemoveTaskResultRequest) =>
  useRequest<string, RemoveTaskResultRequest>(
    {
      url: NodeIPCServerUrl.Aria2RemoveTaskResult,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 检查任务目标文件是否存在及大小
export const useCheckTaskFileExists = (
  initConfig: CheckTaskFileExistsRequest,
) =>
  useRequest<CheckTaskFileExistsResponse, CheckTaskFileExistsRequest>(
    {
      url: NodeIPCServerUrl.Aria2CheckTaskFileExists,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 获取任务磁力链接
export const useGetTaskMagnet = (initConfig: GetTaskMagnetRequest) =>
  useRequest<GetTaskMagnetResponse, GetTaskMagnetRequest>(
    {
      url: NodeIPCServerUrl.Aria2GetTaskMagnet,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// 获取任务重试预填数据
export const useGetTaskRequestPrefill = (
  initConfig: GetTaskRequestPrefillRequest,
) =>
  useRequest<TaskRequestPrefill, GetTaskRequestPrefillRequest>(
    {
      url: NodeIPCServerUrl.Aria2GetTaskRequestPrefill,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );
