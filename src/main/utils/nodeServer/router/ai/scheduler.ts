/**
 * 自主任务调度器路由映射
 */

import { NodeIPCServerUrl } from '../../consts/router';
import { schedulerRpcHandlers } from '../../server/scheduler/schedulerRpc';

export default {
  [NodeIPCServerUrl.SchedulerTasksList]: schedulerRpcHandlers.schedulerTasksList,
  [NodeIPCServerUrl.SchedulerTaskSave]: schedulerRpcHandlers.schedulerTaskSave,
  [NodeIPCServerUrl.SchedulerTaskDelete]:
    schedulerRpcHandlers.schedulerTaskDelete,
  [NodeIPCServerUrl.SchedulerTaskToggle]:
    schedulerRpcHandlers.schedulerTaskToggle,
  [NodeIPCServerUrl.SchedulerTaskRunNow]:
    schedulerRpcHandlers.schedulerTaskRunNow,
  [NodeIPCServerUrl.SchedulerTargetsList]:
    schedulerRpcHandlers.schedulerTargetsList,
};
