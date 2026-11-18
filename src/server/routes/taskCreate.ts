import type { Request, Response } from 'express';
import type { BeforeCreatePluginRequest } from '../../main/utils/downloadPlugins/hookTypes';
import type { HeadlessAuthRuntime } from '../auth/runtime';
import type { Principal } from '../auth/principal';
import { canWriteTasks } from '../auth/roles';
import { HttpError } from '../core/errors';
import type { PluginHookDispatcher } from '../core/plugins';
import type {
  AddTorrentResult,
  BtDuplicatePolicy,
  DownloadCore,
  ServerConfig,
} from '../core/types';
import { auditPermissionDenied, readPrincipal } from '../middleware/auth';

/** 种子创建上下文 */
export interface TorrentCreateContext {
  /** 下载核心 */
  core: DownloadCore;
  /** 服务配置 */
  config: ServerConfig;
  /** 创建前插件钩子 */
  hooks?: PluginHookDispatcher;
  /** 认证运行时 */
  services?: HeadlessAuthRuntime;
  /** 当前身份 */
  principal: Principal | null;
}

/** 种子创建载荷 */
export interface TorrentCreatePayload {
  /** 种子 base64 */
  torrent?: string;
  /** 种子原始字节 */
  buffer?: Buffer;
  /** 目标目录 */
  dir?: string;
  /** 补充下载地址 */
  uris: string[];
  /** 附加选项 */
  options?: Record<string, unknown>;
  /** 去重策略 */
  duplicatePolicy?: BtDuplicatePolicy;
  /** 可选输出名称 */
  name?: string;
}

/** 种子提交上下文 */
export interface TorrentSubmitContext {
  /** 下载核心 */
  core: DownloadCore;
  /** 认证运行时 */
  services?: HeadlessAuthRuntime;
  /** 当前身份 */
  principal: Principal | null;
}

/** 种子提交载荷，已完成插件前处理 */
export interface TorrentSubmitPayload {
  /** 种子 base64 */
  torrent?: string;
  /** 种子原始字节 */
  buffer?: Buffer;
  /** 目标目录 */
  dir?: string;
  /** 补充下载地址 */
  uris: string[];
  /** 附加选项 */
  options?: Record<string, unknown>;
  /** 去重策略 */
  duplicatePolicy?: BtDuplicatePolicy;
  /** 可选输出名称 */
  name?: string;
}

/**
 * 断言具备任务写权限
 * @param req 请求
 * @param res 响应
 * @param services 认证运行时
 * @returns 当前身份
 */
export const assertTaskWrite = (
  req: Request,
  res: Response,
  services?: HeadlessAuthRuntime,
): Principal | null => {
  const principal = readPrincipal(res);
  if (!services || !principal) {
    return principal;
  }
  if (!canWriteTasks(principal.roles)) {
    auditPermissionDenied(services.audit, req, principal, 'tasks:write');
    throw new HttpError(403, 'PERMISSION_DENIED', '权限不足');
  }
  return principal;
};

/**
 * 执行创建前插件钩子并返回合并后的请求
 * @param hooks 插件钩子
 * @param request 原始请求
 * @returns 合并后的请求
 */
export const applyBeforeCreate = async (
  hooks: PluginHookDispatcher | undefined,
  request: BeforeCreatePluginRequest,
): Promise<BeforeCreatePluginRequest> => {
  if (!hooks) {
    return request;
  }
  const result = await hooks.dispatchBeforeCreate(request);
  return result.request;
};

/**
 * 将原始选项转换为插件选项
 * @param value 原始选项
 * @returns 插件选项
 */
export const toPluginOptions = (
  value: Record<string, unknown> | undefined,
): BeforeCreatePluginRequest['options'] => {
  if (!value) {
    return undefined;
  }
  const result: Record<string, string | string[]> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') {
      result[key] = item;
    } else if (
      Array.isArray(item) &&
      item.every((entry) => typeof entry === 'string')
    ) {
      result[key] = item;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
};

/**
 * 提交种子任务并认领归属
 * @param context 提交上下文
 * @param payload 提交载荷
 * @returns 添加结果
 */
export const submitTorrentTask = async (
  context: TorrentSubmitContext,
  payload: TorrentSubmitPayload,
): Promise<AddTorrentResult> => {
  const common = {
    dir: payload.dir,
    uris: payload.uris.length > 0 ? payload.uris : undefined,
    options: payload.options,
    duplicatePolicy: payload.duplicatePolicy,
    name: payload.name,
  };
  const result =
    payload.buffer !== undefined
      ? await context.core.addTorrentBuffer({
          torrent: payload.buffer,
          ...common,
        })
      : await context.core.addTorrentTasks({
          torrent: payload.torrent ?? '',
          ...common,
        });
  if (context.services && context.principal) {
    context.services.ownership.claimMany(result.gids, context.principal);
  }
  return result;
};

/**
 * 创建种子任务，执行插件前处理并提交
 * @param context 创建上下文
 * @param payload 创建载荷
 * @returns 添加结果
 */
export const createTorrentTask = async (
  context: TorrentCreateContext,
  payload: TorrentCreatePayload,
): Promise<AddTorrentResult> => {
  const prepared = await applyBeforeCreate(context.hooks, {
    taskType: 'torrent',
    uris: payload.uris,
    saveDir: payload.dir?.trim() || context.config.downloadDir,
    options: toPluginOptions(payload.options),
  });
  return submitTorrentTask(
    {
      core: context.core,
      services: context.services,
      principal: context.principal,
    },
    {
      torrent: payload.torrent,
      buffer: payload.buffer,
      dir: context.hooks ? prepared.saveDir : payload.dir,
      uris: context.hooks ? prepared.uris : payload.uris,
      options: context.hooks ? prepared.options : payload.options,
      duplicatePolicy: payload.duplicatePolicy,
      name: payload.name,
    },
  );
};
