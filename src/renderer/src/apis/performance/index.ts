import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  CpuUsageResult,
  MemoryUsageResult,
  NetworkSpeedResult,
  DiskUsageResult,
  GpuUsageResult,
} from '../../../../main/utils/native/performance';

// 获取CPU使用率
export const usePerformanceCpu = (manual: boolean = false) =>
  useRequest<CpuUsageResult>(
    {
      url: NodeIPCServerUrl.PerformanceCpu,
      method: 'post',
    },
    {
      manual,
    },
  );

// 获取内存使用情况
export const usePerformanceMemory = (manual: boolean = false) =>
  useRequest<MemoryUsageResult>(
    {
      url: NodeIPCServerUrl.PerformanceMemory,
      method: 'post',
    },
    {
      manual,
    },
  );

// 获取网络实时速度
export const usePerformanceNetwork = (manual: boolean = false) =>
  useRequest<NetworkSpeedResult>(
    {
      url: NodeIPCServerUrl.PerformanceNetwork,
      method: 'post',
    },
    {
      manual,
    },
  );

// 获取硬盘使用情况
export const usePerformanceDisk = (manual: boolean = false) =>
  useRequest<DiskUsageResult[]>(
    {
      url: NodeIPCServerUrl.PerformanceDisk,
      method: 'post',
    },
    {
      manual,
    },
  );

// 获取显卡使用情况
export const usePerformanceGpu = (manual: boolean = false) =>
  useRequest<GpuUsageResult[]>(
    {
      url: NodeIPCServerUrl.PerformanceGpu,
      method: 'post',
    },
    {
      manual,
    },
  );
