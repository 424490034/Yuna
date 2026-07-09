/**
 * Cron API Hooks
 * 基于 useRequest 封装的定时任务相关请求 hooks
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import type { CronJob, CronJobCreateInput, CronJobUpdateInput } from '../types/cron';

/* 定时任务列表响应 */
type CronListResponse = CronJob[];

/* 创建定时任务参数 */
type CronCreateParams = CronJobCreateInput;

/* 更新定时任务参数 */
type CronUpdateParams = { id: string } & CronJobUpdateInput;

/* 删除定时任务参数 */
type CronDeleteParams = { id: string };

/* 切换启停参数 */
type CronToggleParams = { id: string; enabled: boolean };

/* 手动触发参数 */
type CronTriggerParams = { id: string };

export type {
  CronListResponse,
  CronCreateParams,
  CronUpdateParams,
  CronDeleteParams,
  CronToggleParams,
  CronTriggerParams,
};

/* 获取定时任务列表（手动触发） */
export const useCronList = () =>
  useRequest<CronListResponse>({
    url: NodeIPCServerUrl.OpenClawCronList,
    method: 'get',
  }, { manual: true });

/* 创建定时任务（手动触发） */
export const useCronCreate = () =>
  useRequest<CronJob, CronCreateParams>({
    url: NodeIPCServerUrl.OpenClawCronCreate,
    method: 'post',
  }, { manual: true });

/* 更新定时任务（手动触发） */
export const useCronUpdate = () =>
  useRequest<CronJob, CronUpdateParams>({
    url: NodeIPCServerUrl.OpenClawCronUpdate,
    method: 'post',
  }, { manual: true });

/* 删除定时任务（手动触发） */
export const useCronDelete = () =>
  useRequest<void, CronDeleteParams>({
    url: NodeIPCServerUrl.OpenClawCronDel,
    method: 'post',
  }, { manual: true });

/* 切换定时任务启停（手动触发） */
export const useCronToggle = () =>
  useRequest<void, CronToggleParams>({
    url: NodeIPCServerUrl.OpenClawCronToggle,
    method: 'post',
  }, { manual: true });

/* 手动触发定时任务（手动触发） */
export const useCronTrigger = () =>
  useRequest<void, CronTriggerParams>({
    url: NodeIPCServerUrl.OpenClawCronTrigger,
    method: 'post',
  }, { manual: true });
