/** 性能看门狗诊断快照 API（nodeServer POST 只读通道） */

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type { PerfWatchdogSnapshotResult } from '../types/perfWatchdogTypes';
import type { PerfWatchdogRawSamplesResult } from '../types/perfWatchdogTypes';

/** 读取性能看门狗快照（手动触发，避免面板挂载即高频请求） */
export const usePerfWatchdogSnapshot = () =>
  useRequest<PerfWatchdogSnapshotResult>(
    {
      url: NodeIPCServerUrl.DoctorPerfWatchdogSnapshot,
      method: 'post',
    },
    { manual: true },
  );

/** 读取性能看门狗窗口内原始采样（导出用，手动触发） */
export const usePerfWatchdogRawSamples = () =>
  useRequest<PerfWatchdogRawSamplesResult>(
    {
      url: NodeIPCServerUrl.DoctorPerfWatchdogSamples,
      method: 'post',
    },
    { manual: true },
  );
