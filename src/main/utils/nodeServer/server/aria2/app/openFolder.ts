import { mkdir } from 'node:fs/promises';
import { shell } from 'electron';
import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { resolveAppPaths } from './appPaths';

/** 可打开的目录目标 */
export type AppFolderTarget = 'settings' | 'logs' | 'user-data';

/** 打开目录请求 */
export interface OpenAppFolderRequest {
  /** 目录目标 */
  target: AppFolderTarget;
}

/** 打开目录响应 */
export interface OpenAppFolderResponse {
  /** 目录目标 */
  target: AppFolderTarget;
  /** 实际目录路径 */
  path: string;
  /** 是否已交给系统打开 */
  opened: boolean;
  /** 失败原因 */
  error?: string;
}

/** 合法目标集合 */
const FOLDER_TARGETS: readonly AppFolderTarget[] = [
  'settings',
  'logs',
  'user-data',
];

/**
 * 判断目录目标是否合法
 * @param value 原始目标
 * @returns 是否合法
 */
export const isAppFolderTarget = (value: unknown): value is AppFolderTarget =>
  typeof value === 'string' &&
  FOLDER_TARGETS.includes(value as AppFolderTarget);

type OpenAppFolderProps = LogicFuncProps<
  OpenAppFolderRequest,
  OpenAppFolderResponse
>;

/**
 * 在系统文件管理器中打开应用目录
 * 仅允许固定目标，避免任意路径访问
 */
export default async function openAppFolder({
  requestBody,
}: OpenAppFolderProps): Promise<OpenAppFolderResponse> {
  const target = requestBody.body.target;
  if (!isAppFolderTarget(target)) {
    throw new Error('无效的目录目标');
  }

  const logPath = Aria2Application.context?.get('log-path');
  const paths = resolveAppPaths(
    typeof logPath === 'string' ? logPath : undefined,
  );
  const path =
    target === 'settings'
      ? paths.settingsFolder
      : target === 'logs'
        ? paths.logFolder
        : paths.userDataPath;

  try {
    await mkdir(path, { recursive: true });
    const openError = await shell.openPath(path);
    if (openError) {
      aria2Logger.warn('[Aria2-Server] 打开目录失败:', openError);
      return { target, path, opened: false, error: openError };
    }
    return { target, path, opened: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    aria2Logger.warn('[Aria2-Server] 打开目录异常:', message);
    return { target, path, opened: false, error: message };
  }
}
