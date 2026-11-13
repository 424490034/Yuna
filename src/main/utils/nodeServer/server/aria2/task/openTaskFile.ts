import { stat } from 'node:fs/promises';
import { win32, posix } from 'node:path';
import { shell } from 'electron';
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 打开任务文件请求
 */
export interface OpenTaskFileRequest {
  /** 任务 GID */
  gid: string;
}

/** 打开任务文件的错误分类 */
export type OpenTaskFileErrorCode =
  | 'task-not-found'
  | 'not-completed'
  | 'not-single-file'
  | 'invalid-path'
  | 'file-not-found'
  | 'open-failed';

/**
 * 打开任务文件响应
 */
export interface OpenTaskFileResponse {
  /** 任务 GID */
  gid: string;
  /** 实际打开的文件路径 */
  path: string;
  /** 是否已成功交给系统打开 */
  opened: boolean;
  /** 失败分类 */
  errorCode?: OpenTaskFileErrorCode;
  /** 失败原因 */
  error?: string;
}

/** 任务状态中用于打开文件的字段 */
interface TaskOpenStatus {
  /** 任务状态 */
  status?: string;
  /** 下载目录 */
  dir?: string;
  /** 文件列表 */
  files?: Array<{ path: string }>;
}

type OpenTaskFileProps = LogicFuncProps<
  OpenTaskFileRequest,
  OpenTaskFileResponse
>;

/** Windows 设备命名空间前缀 */
const WINDOWS_DEVICE_PREFIXES = ['//?/', '//./'];

/**
 * 校验并规范化任务输出路径
 * @param value 任务记录中的路径
 * @param platform 当前平台
 * @returns 可交给系统打开的路径，非法时返回 null
 */
export const normalizeTaskOutputPath = (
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
  const normalized = platform === 'win32' ? win32.normalize(value) : value;
  const slashPath = normalized.replaceAll('\\', '/');
  if (WINDOWS_DEVICE_PREFIXES.some((prefix) => slashPath.startsWith(prefix))) {
    return null;
  }
  return normalized;
};

/**
 * 打开已完成单文件任务的目标文件核心逻辑
 * 业务失败以结构化错误返回，不向调用方抛出
 * @param request 打开文件请求
 * @param platform 当前平台，便于测试注入
 * @returns 打开结果
 */
export async function openTaskFileCore(
  { gid }: OpenTaskFileRequest,
  platform: NodeJS.Platform = process.platform,
): Promise<OpenTaskFileResponse> {
  if (!gid) {
    throw new Error('任务 GID 不能为空');
  }

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2 引擎客户端未初始化');
  }

  aria2Logger.info('[Aria2-Server] 打开任务文件:', gid);

  // 读取任务状态与文件明细
  const task = (await client.fetchTaskItem({
    gid,
    keys: ['status', 'dir', 'files'],
  })) as TaskOpenStatus | undefined;
  if (!task) {
    return {
      gid,
      path: '',
      opened: false,
      errorCode: 'task-not-found',
      error: '未找到任务',
    };
  }
  if (task.status !== 'complete') {
    return {
      gid,
      path: '',
      opened: false,
      errorCode: 'not-completed',
      error: '仅已完成任务支持打开文件',
    };
  }
  if ((task.files?.length ?? 0) !== 1) {
    return {
      gid,
      path: '',
      opened: false,
      errorCode: 'not-single-file',
      error: '仅单文件任务支持直接打开',
    };
  }

  // 只信任任务记录中的路径，并拒绝非法系统路径
  const rawPath = task.files?.[0]?.path ?? '';
  const outputPath = normalizeTaskOutputPath(rawPath, platform);
  if (!outputPath) {
    return {
      gid,
      path: rawPath,
      opened: false,
      errorCode: 'invalid-path',
      error: '任务文件路径无效',
    };
  }

  // 打开前确认目标仍为普通文件
  try {
    const info = await stat(outputPath);
    if (!info.isFile()) {
      throw new Error('目标不是普通文件');
    }
  } catch (err) {
    return {
      gid,
      path: outputPath,
      opened: false,
      errorCode: 'file-not-found',
      error: (err as Error).message,
    };
  }

  try {
    const openError = await shell.openPath(outputPath);
    if (openError) {
      aria2Logger.warn('[Aria2-Server] 打开任务文件失败:', openError);
      return {
        gid,
        path: outputPath,
        opened: false,
        errorCode: 'open-failed',
        error: openError,
      };
    }
  } catch (err) {
    return {
      gid,
      path: outputPath,
      opened: false,
      errorCode: 'open-failed',
      error: (err as Error).message,
    };
  }

  return { gid, path: outputPath, opened: true };
}

/**
 * 打开任务文件路由处理器
 * @param props 路由请求上下文
 * @returns 打开结果
 */
export default async function openTaskFile({
  requestBody,
}: OpenTaskFileProps): Promise<OpenTaskFileResponse> {
  return openTaskFileCore(requestBody.body);
}
