import { stat } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import { win32, posix } from 'node:path';
import { shell } from 'electron';
import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';

/** 打开任务目录请求 */
export interface OpenTaskFolderRequest {
  /** 目标路径，允许为文件或目录 */
  path: string;
  /** 是否以文件定位方式打开 */
  select?: boolean;
}

/** 打开任务目录错误分类 */
export type OpenTaskFolderErrorCode =
  | 'invalid-path'
  | 'not-found'
  | 'unsupported-target'
  | 'open-failed';

/** 打开任务目录响应 */
export interface OpenTaskFolderResponse {
  /** 实际处理的路径 */
  path: string;
  /** 是否已交给系统打开 */
  opened: boolean;
  /** 失败分类 */
  errorCode?: OpenTaskFolderErrorCode;
  /** 失败原因 */
  error?: string;
}

type OpenTaskFolderProps = LogicFuncProps<
  OpenTaskFolderRequest,
  OpenTaskFolderResponse
>;

/**
 * 校验任务目录路径
 * 仅接受绝对路径，保持原始分隔符以适配各平台
 * @param value 原始路径
 * @param platform 当前平台
 * @returns 合法路径或 null
 */
export const resolveTaskFolderPath = (
  value: string,
  platform: NodeJS.Platform = process.platform,
): string | null => {
  if (!value || value.includes('\0')) {
    return null;
  }
  const pathApi = platform === 'win32' ? win32 : posix;
  if (!pathApi.isAbsolute(value)) {
    return null;
  }
  return value;
};

/**
 * 打开任务文件或目录核心逻辑
 * 文件定位后交给系统文件管理器，目录直接打开
 * @param request 打开请求
 * @param platform 当前平台，便于测试注入
 * @returns 打开结果
 */
export async function openTaskFolderCore(
  request: OpenTaskFolderRequest,
  platform: NodeJS.Platform = process.platform,
): Promise<OpenTaskFolderResponse> {
  const target = resolveTaskFolderPath(request.path, platform);
  if (!target) {
    return {
      path: request.path,
      opened: false,
      errorCode: 'invalid-path',
      error: '任务路径无效',
    };
  }

  // 打开前确认目标存在
  let info: Stats;
  try {
    info = await stat(target);
  } catch (err) {
    return {
      path: target,
      opened: false,
      errorCode: 'not-found',
      error: (err as Error).message,
    };
  }

  // 文件交由系统文件管理器定位；select 仅用于渲染侧表达文件定位意图
  if (info.isFile()) {
    try {
      shell.showItemInFolder(target);
      return { path: target, opened: true };
    } catch (err) {
      aria2Logger.warn('[Aria2-Server] 定位任务文件失败:', (err as Error).message);
      return {
        path: target,
        opened: false,
        errorCode: 'open-failed',
        error: (err as Error).message,
      };
    }
  }

  // 目录直接交给系统文件管理器打开
  if (info.isDirectory()) {
    try {
      const openError = await shell.openPath(target);
      if (openError) {
        aria2Logger.warn('[Aria2-Server] 打开任务目录失败:', openError);
        return {
          path: target,
          opened: false,
          errorCode: 'open-failed',
          error: openError,
        };
      }
      return { path: target, opened: true };
    } catch (err) {
      aria2Logger.warn('[Aria2-Server] 打开任务目录异常:', (err as Error).message);
      return {
        path: target,
        opened: false,
        errorCode: 'open-failed',
        error: (err as Error).message,
      };
    }
  }

  return {
    path: target,
    opened: false,
    errorCode: 'unsupported-target',
    error: '目标既不是文件也不是目录',
  };
}

/**
 * 打开任务文件或目录路由处理器
 * @param props 路由请求上下文
 * @returns 打开结果
 */
export default async function openTaskFolder({
  requestBody,
}: OpenTaskFolderProps): Promise<OpenTaskFolderResponse> {
  return openTaskFolderCore(requestBody.body);
}
