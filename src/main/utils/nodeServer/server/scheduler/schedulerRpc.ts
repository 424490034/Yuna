/**
 * schedulerRpc — 自主任务 nodeServer handlers
 *
 * 统一读取 requestBody.body，返回 { success, ... }；异常收敛为 success=false。
 */

import { ideSchedulerService } from './IdeSchedulerService';
import type {
  SchedulerPushTarget,
  SchedulerTaskSaveInput,
  SchedulerTaskView,
  SchedulerPushTargetOption,
} from './schedulerTypes';

/** handler 入参 */
interface SchedulerHandlerProps {
  /** Express 请求信封 */
  requestBody: { body: Record<string, unknown> };
}

/** 服务最小接口（便于单测注入） */
export interface SchedulerRpcService {
  /** 任务列表 */
  listTasks: () => Promise<SchedulerTaskView[]>;
  /** 可选推送目标 */
  listTargets: () => Promise<SchedulerPushTargetOption[]>;
  /** 保存任务 */
  saveTask: (input: SchedulerTaskSaveInput) => Promise<unknown>;
  /** 删除任务 */
  deleteTask: (id: string) => Promise<void>;
  /** 启停任务 */
  setEnabled: (id: string, enabled: boolean) => Promise<unknown>;
  /** 立即执行 */
  runNow: (id: string) => Promise<{ ok: boolean; error?: string }>;
}

/** 读取非空字符串 */
function readStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 读取字符串数组 */
function readStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** 解析推送目标 */
function readPushTarget(value: unknown): SchedulerPushTarget | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const channelType = readStr(record.channelType);
  const accountId = readStr(record.accountId);
  const externalChatId = readStr(record.externalChatId);
  if (!channelType || !accountId || !externalChatId) {
    return null;
  }
  return { channelType, accountId, externalChatId };
}

/** 解析保存入参 */
function parseSaveInput(body: Record<string, unknown>): SchedulerTaskSaveInput {
  const id = readStr(body.id);
  return {
    ...(id ? { id } : {}),
    name: readStr(body.name),
    ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
    times: readStringArray(body.times),
    sites: readStringArray(body.sites) as SchedulerTaskSaveInput['sites'],
    pushTarget: readPushTarget(body.pushTarget),
  };
}

/** 构造 handler 映射 */
export function createSchedulerRpcHandlers(
  service: SchedulerRpcService,
): Record<string, (props: SchedulerHandlerProps) => Promise<Record<string, unknown>>> {
  return {
    /** 任务列表 */
    schedulerTasksList: async () => {
      try {
        return { success: true, tasks: await service.listTasks() };
      } catch (error) {
        return { success: false, error: errorText(error) };
      }
    },
    /** 保存任务 */
    schedulerTaskSave: async ({ requestBody }) => {
      try {
        const task = await service.saveTask(parseSaveInput(requestBody.body ?? {}));
        return { success: true, task };
      } catch (error) {
        return { success: false, error: errorText(error) };
      }
    },
    /** 删除任务 */
    schedulerTaskDelete: async ({ requestBody }) => {
      const id = readStr(requestBody.body?.id);
      if (!id) {
        return { success: false, error: '缺少任务 id' };
      }
      try {
        await service.deleteTask(id);
        return { success: true };
      } catch (error) {
        return { success: false, error: errorText(error) };
      }
    },
    /** 启停任务 */
    schedulerTaskToggle: async ({ requestBody }) => {
      const id = readStr(requestBody.body?.id);
      if (!id) {
        return { success: false, error: '缺少任务 id' };
      }
      try {
        const task = await service.setEnabled(id, requestBody.body?.enabled === true);
        return { success: true, task };
      } catch (error) {
        return { success: false, error: errorText(error) };
      }
    },
    /** 立即执行 */
    schedulerTaskRunNow: async ({ requestBody }) => {
      const id = readStr(requestBody.body?.id);
      if (!id) {
        return { success: false, error: '缺少任务 id' };
      }
      try {
        const result = await service.runNow(id);
        return result.ok
          ? { success: true }
          : { success: false, error: result.error ?? '执行失败' };
      } catch (error) {
        return { success: false, error: errorText(error) };
      }
    },
    /** 可选推送目标 */
    schedulerTargetsList: async () => {
      try {
        return { success: true, targets: await service.listTargets() };
      } catch (error) {
        return { success: false, error: errorText(error) };
      }
    },
  };
}

/** 提取错误文案 */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 默认 handler 映射（供路由注册） */
export const schedulerRpcHandlers = createSchedulerRpcHandlers(ideSchedulerService);
