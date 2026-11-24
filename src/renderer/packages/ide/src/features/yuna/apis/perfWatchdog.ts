/** 性能看门狗诊断快照 API（nodeServer POST 只读通道） */

import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';
import type { PerfWatchdogSnapshotResult } from '../types/perfWatchdogTypes';

/** 读取性能看门狗快照（手动触发，避免面板挂载即高频请求） */
export const usePerfWatchdogSnapshot = () =>
  useRequest<PerfWatchdogSnapshotResult>(
    {
      url: NodeIPCServerUrl.DoctorPerfWatchdogSnapshot,
      method: 'post',
    },
    { manual: true },
  );
