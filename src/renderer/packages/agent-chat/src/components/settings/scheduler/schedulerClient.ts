/**
 * schedulerClient — 自主任务接口类型与请求 Hook
 */

import { useCallback } from 'react';
import { NodeIPCServerUrl } from '../../../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../../../vendor/renderer/packages/ide/src/hooks/useRequest';

/** 运行记录视图 */
export interface SchedulerRunRecordView {
  /** 开始时间 */
  startedAt: number;
  /** 结束时间 */
  finishedAt: number | null;
  /** 状态 */
  status: 'completed' | 'failed';
  /** 失败原因 */
  error: string | null;
  /** 推送状态 */
  pushStatus: 'sent' | 'failed' | 'skipped' | 'none';
  /** 推送失败原因 */
  pushError: string | null;
  /** 正文摘要 */
  textPreview: string;
}

/** 渠道推送目标 */
export interface SchedulerPushTargetView {
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部会话 id */
  externalChatId: string;
}

/** 推送目标选项 */
export interface SchedulerPushTargetOption {
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部会话 id */
  externalChatId: string;
  /** 会话类型 */
  chatKind: string;
  /** 展示文案 */
  label: string;
}

/** 任务视图 */
export interface SchedulerTaskView {
  /** 任务 id */
  id: string;
  /** 名称 */
  name: string;
  /** 是否启用 */
  enabled: boolean;
  /** 每日时刻 */
  times: string[];
  /** 站点 */
  sites: string[];
  /** 推送目标 */
  pushTarget: SchedulerPushTargetView | null;
  /** 是否运行中 */
  running: boolean;
  /** 上次状态 */
  lastStatus: 'completed' | 'failed' | 'missed' | null;
  /** 上次失败原因 */
  lastError: string | null;
  /** 上次摘要 */
  lastResultText: string | null;
  /** 上次运行时间 */
  lastRunAt: number | null;
  /** 下次运行时间 */
  nextRunAt: number | null;
  /** 最近运行记录 */
  recentRuns: SchedulerRunRecordView[];
}

/** 保存任务入参 */
export interface SchedulerTaskSaveInput {
  /** 任务 id（空表示新建） */
  id?: string;
  /** 名称 */
  name: string;
  /** 是否启用 */
  enabled?: boolean;
  /** 每日时刻 */
  times: string[];
  /** 站点 */
  sites: string[];
  /** 推送目标 */
  pushTarget: SchedulerPushTargetView | null;
}

/** 列表响应 */
interface SchedulerListResponse {
  /** 是否成功 */
  success: boolean;
  /** 任务列表 */
  tasks?: SchedulerTaskView[];
  /** 失败原因 */
  error?: string;
}

/** 目标列表响应 */
interface SchedulerTargetsResponse {
  /** 是否成功 */
  success: boolean;
  /** 目标列表 */
  targets?: SchedulerPushTargetOption[];
  /** 失败原因 */
  error?: string;
}

/** 操作响应 */
interface SchedulerActionResponse {
  /** 是否成功 */
  success: boolean;
  /** 失败原因 */
  error?: string;
}

/** 任务列表 Hook */
export function useSchedulerTasks(): {
  tasks: SchedulerTaskView[];
  loading: boolean;
  refresh: () => Promise<SchedulerListResponse>;
} {
  const [{ data, loading }, fetchList] = useRequest<
    SchedulerListResponse,
    Record<string, never>
  >(
    { url: NodeIPCServerUrl.SchedulerTasksList, method: 'post' },
    { manual: true },
  );
  const refresh = useCallback(async (): Promise<SchedulerListResponse> => {
    const response = await fetchList({ data: {} });
    return response.data;
  }, [fetchList]);
  return { tasks: data?.tasks ?? [], loading, refresh };
}

/** 推送目标 Hook */
export function useSchedulerTargets(): {
  targets: SchedulerPushTargetOption[];
  refresh: () => Promise<SchedulerTargetsResponse>;
} {
  const [{ data }, fetchTargets] = useRequest<
    SchedulerTargetsResponse,
    Record<string, never>
  >(
    { url: NodeIPCServerUrl.SchedulerTargetsList, method: 'post' },
    { manual: true },
  );
  const refresh = useCallback(async (): Promise<SchedulerTargetsResponse> => {
    const response = await fetchTargets({ data: {} });
    return response.data;
  }, [fetchTargets]);
  return { targets: data?.targets ?? [], refresh };
}

/** 通用操作 Hook */
export function useSchedulerAction<TBody extends Record<string, unknown>>(
  url: NodeIPCServerUrl,
): {
  loading: boolean;
  execute: (body: TBody) => Promise<SchedulerActionResponse>;
} {
  const [{ loading }, run] = useRequest<SchedulerActionResponse, TBody>(
    { url, method: 'post' },
    { manual: true },
  );
  const execute = useCallback(
    async (body: TBody): Promise<SchedulerActionResponse> => {
      const response = await run({ data: body });
      return response.data;
    },
    [run],
  );
  return { loading, execute };
}
