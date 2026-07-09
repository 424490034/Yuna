import { NodeIPCServerUrl } from '../../consts/router';
import {
  performanceCpu,
  performanceMemory,
  performanceNetwork,
  performanceDisk,
  performanceGpu,
} from '../../server/performance';

export const performanceRouter = {
  [NodeIPCServerUrl.PerformanceCpu]: performanceCpu,
  [NodeIPCServerUrl.PerformanceMemory]: performanceMemory,
  [NodeIPCServerUrl.PerformanceNetwork]: performanceNetwork,
  [NodeIPCServerUrl.PerformanceDisk]: performanceDisk,
  [NodeIPCServerUrl.PerformanceGpu]: performanceGpu,
};
