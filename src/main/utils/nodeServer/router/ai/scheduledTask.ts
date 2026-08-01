// info 定时任务管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  listHandler,
  createHandler,
  updateHandler,
  deleteHandler,
  toggleHandler,
  triggerHandler,
} from '../../server/ai/scheduledTask';

export default {
  [NodeIPCServerUrl.ScheduledTaskList]: listHandler,
  [NodeIPCServerUrl.ScheduledTaskCreate]: createHandler,
  [NodeIPCServerUrl.ScheduledTaskUpdate]: updateHandler,
  [NodeIPCServerUrl.ScheduledTaskDelete]: deleteHandler,
  [NodeIPCServerUrl.ScheduledTaskToggle]: toggleHandler,
  [NodeIPCServerUrl.ScheduledTaskTrigger]: triggerHandler,
};