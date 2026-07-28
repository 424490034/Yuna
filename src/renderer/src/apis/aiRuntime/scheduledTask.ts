// info 定时任务管理前端 API hooks
import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';

// 定时任务配置
export interface ScheduledTaskConfig {
  id: string;
  name: string;
  cron: string;
  prompt: string;
  agentId: string;
  channelId: string;
  enabled: boolean;
  lastRun: string | null;
  nextRun: string | null;
}

// info 获取任务列表（自动加载）
export const useScheduledTaskList = () =>
  useRequest<{ data: ScheduledTaskConfig[] }>(
    {
      url: NodeIPCServerUrl.ScheduledTaskList,
      method: 'post',
    },
    { manual: false },
  );

// info 创建任务
export const useScheduledTaskCreate = () =>
  useRequest<{ data: ScheduledTaskConfig }, Omit<ScheduledTaskConfig, 'id' | 'lastRun' | 'nextRun'>>(
    {
      url: NodeIPCServerUrl.ScheduledTaskCreate,
      method: 'post',
    },
    { manual: true },
  );

// info 更新任务
export const useScheduledTaskUpdate = () =>
  useRequest<{ data: { ok: boolean } }, { id: string; patch: Partial<ScheduledTaskConfig> }>(
    {
      url: NodeIPCServerUrl.ScheduledTaskUpdate,
      method: 'post',
    },
    { manual: true },
  );

// info 删除任务
export const useScheduledTaskDelete = () =>
  useRequest<{ data: { ok: boolean } }, { id: string }>(
    {
      url: NodeIPCServerUrl.ScheduledTaskDelete,
      method: 'post',
    },
    { manual: true },
  );

// info 切换任务启用状态
export const useScheduledTaskToggle = () =>
  useRequest<{ data: { ok: boolean } }, { id: string; enabled: boolean }>(
    {
      url: NodeIPCServerUrl.ScheduledTaskToggle,
      method: 'post',
    },
    { manual: true },
  );

// info 立即触发任务
export const useScheduledTaskTrigger = () =>
  useRequest<{ data: { ok: boolean } }, { id: string }>(
    {
      url: NodeIPCServerUrl.ScheduledTaskTrigger,
      method: 'post',
    },
    { manual: true },
  );