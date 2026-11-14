import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  SpeedLimitAdaptive,
  SpeedLimitSchedule,
  SpeedLimitSettings,
  SpeedLimitState,
  SpeedLimitVideoApp,
  SpeedTestResult,
  TurtleState,
} from '../../../../main/utils/aria2/speedLimit';
import type { SetSpeedLimitProfileRequest } from '../../../../main/utils/nodeServer/server/aria2/speedLimit/setProfile';
import type { SetSpeedLimitTurtleRequest } from '../../../../main/utils/nodeServer/server/aria2/speedLimit/setTurtle';
import type {
  EstimateSpeedLimitFromPeakRequest,
  EstimateSpeedLimitFromPeakResponse,
} from '../../../../main/utils/nodeServer/server/aria2/speedLimit/estimateFromPeak';

export type {
  SpeedLimitAdaptive,
  SpeedLimitSchedule,
  SpeedLimitSettings,
  SpeedLimitState,
  SpeedLimitVideoApp,
  SpeedTestResult,
  TurtleState,
  SetSpeedLimitProfileRequest,
  SetSpeedLimitTurtleRequest,
  EstimateSpeedLimitFromPeakRequest,
  EstimateSpeedLimitFromPeakResponse,
};

/** 读取限速状态 */
export const useGetSpeedLimitState = (manual = false) =>
  useRequest<SpeedLimitState, null>(
    {
      url: NodeIPCServerUrl.Aria2SpeedLimitGetState,
      method: 'post',
    },
    { manual },
  );

/** 设置低速模式 */
export const useSetSpeedLimitTurtle = () =>
  useRequest<SpeedLimitState, SetSpeedLimitTurtleRequest>(
    {
      url: NodeIPCServerUrl.Aria2SpeedLimitSetTurtle,
      method: 'post',
      data: { turtle: 'off' },
    },
    { manual: true },
  );

/** 设置限速档位 */
export const useSetSpeedLimitProfile = () =>
  useRequest<SpeedLimitState, SetSpeedLimitProfileRequest>(
    {
      url: NodeIPCServerUrl.Aria2SpeedLimitSetProfile,
      method: 'post',
      data: { patch: {} },
    },
    { manual: true },
  );

/** 从历史峰值估算链路容量 */
export const useEstimateSpeedLimitFromPeak = () =>
  useRequest<
    EstimateSpeedLimitFromPeakResponse,
    EstimateSpeedLimitFromPeakRequest
  >(
    {
      url: NodeIPCServerUrl.Aria2SpeedLimitEstimateFromPeak,
      method: 'post',
      data: {},
    },
    { manual: true },
  );

/** 运行限速测速 */
export const useRunSpeedLimitTest = () =>
  useRequest<SpeedTestResult, null>(
    {
      url: NodeIPCServerUrl.Aria2SpeedLimitRunSpeedTest,
      method: 'post',
      data: null,
    },
    { manual: true },
  );
