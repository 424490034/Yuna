import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 从后端导入类型定义
import type { ChangeGlobalOptionsRequest } from '../../../../main/utils/nodeServer/server/aria2/config/changeGlobalOptions';
import type { GlobalOptions } from '../../../../main/utils/nodeServer/server/aria2/config/getGlobalOptions';
import type { GlobalStats } from '../../../../main/utils/nodeServer/server/aria2/config/getGlobalStats';
import type { VersionInfo } from '../../../../main/utils/nodeServer/server/aria2/config/getVersion';
import type { SessionInfo } from '../../../../main/utils/nodeServer/server/aria2/config/getSessionInfo';
import type { EngineStatus } from '../../../../main/utils/nodeServer/server/aria2/config/getEngineStatus';
import type { StartEngineRequest, EngineInfo } from '../../../../main/utils/nodeServer/server/aria2/config/startEngine';
import type { StopEngineRequest } from '../../../../main/utils/nodeServer/server/aria2/config/stopEngine';
import type { RestartEngineRequest, EngineInfo as RestartEngineInfo } from '../../../../main/utils/nodeServer/server/aria2/config/restartEngine';
import type { ResetRpcPortResponse } from '../../../../main/utils/nodeServer/server/aria2/config/resetRpcPort';
import type { MulticallRequest } from '../../../../main/utils/nodeServer/server/aria2/config/multicall';

// 导出类型定义供外部使用
export type { GlobalOptions, ChangeGlobalOptionsRequest, GlobalStats, VersionInfo, SessionInfo, EngineStatus, StartEngineRequest, EngineInfo, StopEngineRequest, RestartEngineRequest, ResetRpcPortResponse, MulticallRequest };

// 获取全局选项
export const useGetGlobalOptions = (manual = false) =>
  useRequest<GlobalOptions, null>(
    {
      url: NodeIPCServerUrl.Aria2GetGlobalOptions,
      method: 'post',
    },
    { manual },
  );

// 更改全局选项
export const useChangeGlobalOptions = (
  initConfig: ChangeGlobalOptionsRequest,
  manual = false,
) =>
  useRequest<string, ChangeGlobalOptionsRequest>(
    {
      url: NodeIPCServerUrl.Aria2ChangeGlobalOptions,
      method: 'post',
      data: initConfig,
    },
    {
      manual,
    },
  );

// 获取全局统计
export const useGetGlobalStats = () =>
  useRequest<GlobalStats, null>({
    url: NodeIPCServerUrl.Aria2GetGlobalStats,
    method: 'post',
  });

// 保存会话
export const useSaveSession = () =>
  useRequest<string, null>({
    url: NodeIPCServerUrl.Aria2SaveSession,
    method: 'post',
  });

// 关闭引擎
export const useShutdownEngine = () =>
  useRequest<string, null>({
    url: NodeIPCServerUrl.Aria2ShutdownEngine,
    method: 'post',
  });

// 强制关闭引擎
export const useForceShutdownEngine = () =>
  useRequest<string, null>({
    url: NodeIPCServerUrl.Aria2ForceShutdownEngine,
    method: 'post',
  }, {
    manual: true,
  });

// 获取版本信息
export const useGetVersion = (manual = false) =>
  useRequest<VersionInfo, null>(
    {
      url: NodeIPCServerUrl.Aria2GetVersion,
      method: 'post',
    },
    { manual },
  );

// 获取会话信息
export const useGetSessionInfo = () =>
  useRequest<SessionInfo, null>({
    url: NodeIPCServerUrl.Aria2GetSessionInfo,
    method: 'post',
  });

// 多重调用
export const useMulticall = (initConfig: MulticallRequest) =>
  useRequest<unknown[], MulticallRequest>({
    url: NodeIPCServerUrl.Aria2Multicall,
    method: 'post',
    data: initConfig,
  });

// 获取引擎状态
export const useGetEngineStatus = (manual = false) =>
  useRequest<EngineStatus, null>(
    {
      url: NodeIPCServerUrl.Aria2GetEngineStatus,
      method: 'post',
    },
    { manual },
  );

// 启动引擎
export const useStartEngine = (initConfig?: StartEngineRequest) =>
  useRequest<EngineInfo, StartEngineRequest | null>({
    url: NodeIPCServerUrl.Aria2StartEngine,
    method: 'post',
    data: initConfig || null,
  });

// 停止引擎
export const useStopEngine = (initConfig?: StopEngineRequest) =>
  useRequest<string, StopEngineRequest | null>({
    url: NodeIPCServerUrl.Aria2StopEngine,
    method: 'post',
    data: initConfig || null,
  });

// 重启引擎
export const useRestartEngine = (initConfig?: RestartEngineRequest) =>
  useRequest<RestartEngineInfo, RestartEngineRequest | null>({
    url: NodeIPCServerUrl.Aria2RestartEngine,
    method: 'post',
    data: initConfig || null,
  },{
    manual: true
  });

// 恢复默认 RPC 端口
export const useResetRpcPort = () =>
  useRequest<ResetRpcPortResponse, null>({
    url: NodeIPCServerUrl.Aria2ResetRpcPort,
    method: 'post',
    data: null,
  }, {
    manual: true,
  });
