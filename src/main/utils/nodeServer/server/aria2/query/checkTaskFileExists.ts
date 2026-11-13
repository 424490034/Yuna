import { stat } from 'node:fs/promises';
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { collectTaskTargetPaths } from '../../../../aria2/utils/btTask';

/**
 * 检查任务目标文件请求
 */
export interface CheckTaskFileExistsRequest {
  /** 任务 GID */
  gid: string;
}

/**
 * 单个目标路径的存在状态
 */
export interface TaskTargetPathState {
  /** 目标路径 */
  path: string;
  /** 是否存在 */
  exists: boolean;
  /** 是否为目录 */
  isDirectory: boolean;
  /** 字节大小，目录为 0 */
  size: number;
}

/**
 * 检查任务目标文件响应
 */
export interface CheckTaskFileExistsResponse {
  /** 是否至少存在一个目标 */
  exists: boolean;
  /** 首个存在目标是否为目录 */
  isDirectory: boolean;
  /** 首个存在目标的字节大小 */
  size: number;
  /** 全部目标路径状态 */
  paths: TaskTargetPathState[];
}

/** 任务状态中用于路径检查的字段 */
interface TaskFileStatus {
  /** 任务状态 */
  status?: string;
  /** 下载目录 */
  dir?: string;
  /** 文件列表 */
  files?: Array<{ path: string }>;
}

type CheckTaskFileExistsProps = LogicFuncProps<
  CheckTaskFileExistsRequest,
  CheckTaskFileExistsResponse
>;

/**
 * 读取单个路径的存在状态
 * @param target 目标路径
 * @returns 路径状态，读取失败视为不存在
 */
const inspectTarget = async (target: string): Promise<TaskTargetPathState> => {
  try {
    const info = await stat(target);
    return {
      path: target,
      exists: true,
      isDirectory: info.isDirectory(),
      size: info.isDirectory() ? 0 : info.size,
    };
  } catch {
    return { path: target, exists: false, isDirectory: false, size: 0 };
  }
};

/**
 * 检查任务目标文件或目录是否存在及大小
 * 供重新下载前的覆盖确认使用
 */
export default async function checkTaskFileExists({
  requestBody,
}: CheckTaskFileExistsProps): Promise<CheckTaskFileExistsResponse> {
  const { gid } = requestBody.body;
  if (!gid) {
    throw new Error('任务 GID 不能为空');
  }

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2 引擎客户端未初始化');
  }

  aria2Logger.info('[Aria2-Server] 检查任务目标文件:', gid);

  // 读取任务文件与目录信息
  const task = (await client.fetchTaskItem({
    gid,
    keys: ['status', 'dir', 'files'],
  })) as TaskFileStatus | undefined;
  if (!task) {
    throw new Error('未找到任务');
  }

  // 逐项检查目标路径，目录与文件统一返回
  const paths = await Promise.all(
    collectTaskTargetPaths(task).map(inspectTarget),
  );
  const primary = paths.find((item) => item.exists);

  return {
    exists: Boolean(primary),
    isDirectory: primary?.isDirectory ?? false,
    size: primary?.size ?? 0,
    paths,
  };
}
