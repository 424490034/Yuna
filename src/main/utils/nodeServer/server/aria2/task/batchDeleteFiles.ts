import { existsSync, lstatSync, rmSync } from 'node:fs';
import { isAbsolute, relative, resolve, dirname } from 'node:path';
import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { Aria2Monitor } from '../../../../aria2/monitor/Aria2Monitor';

/**
 * 批量删除任务与文件请求参数
 */
export interface BatchDeleteFilesRequest {
  /** 任务标识列表 */
  gids: string[];
  /** 是否同时删除本地文件 */
  deleteFiles: boolean;
}

/**
 * 批量删除结果
 */
export interface BatchDeleteFilesResponse {
  /** 逐任务结果 */
  results: Array<{
    gid: string;
    success: boolean;
    deletedFiles: number;
    error: string;
  }>;
  /** 任务总数 */
  totalCount: number;
  /** 成功数 */
  successCount: number;
  /** 失败数 */
  failedCount: number;
  /** 删除文件总数 */
  deletedFileCount: number;
}

type BatchDeleteFilesProps = LogicFuncProps<
  BatchDeleteFilesRequest,
  BatchDeleteFilesResponse
>;

/**
 * 判断目标路径是否位于任务目录内
 * @param target 目标路径
 * @param root 任务目录
 * @returns 是否安全
 */
const isInsideDirectory = (target: string, root: string) => {
  const resolvedTarget = resolve(target);
  const resolvedRoot = resolve(root);
  if (resolvedTarget === resolvedRoot) {
    return false;
  }
  const rel = relative(resolvedRoot, resolvedTarget);
  return rel.length > 0 && !rel.startsWith('..') && !isAbsolute(rel);
};

/**
 * 删除任务对应的本地文件
 * @param dir 任务目录
 * @param filePaths 文件路径列表
 * @returns 删除数量
 */
const deleteTaskFiles = (dir: string, filePaths: string[]) => {
  if (!dir || !isAbsolute(dir)) {
    throw new Error('任务目录无效，已跳过文件删除');
  }

  const root = resolve(dir);
  let deleted = 0;

  filePaths.forEach((filePath) => {
    const target = isAbsolute(filePath) ? filePath : resolve(root, filePath);
    if (!isInsideDirectory(target, root)) {
      return;
    }
    if (!existsSync(target)) {
      return;
    }

    const stats = lstatSync(target);
    if (stats.isDirectory()) {
      return;
    }
    rmSync(target, { force: true });
    deleted += 1;

    // 清理空目录，避免残留种子目录结构
    let parent = dirname(target);
    while (isInsideDirectory(parent, root)) {
      try {
        rmSync(parent, { recursive: false });
      } catch {
        break;
      }
      parent = dirname(parent);
    }
  });

  return deleted;
};

/**
 * 批量删除任务，可选同时删除本地文件
 */
export default async function batchDeleteFiles({
  requestBody,
}: BatchDeleteFilesProps): Promise<BatchDeleteFilesResponse> {
  const { gids, deleteFiles = false } = requestBody.body;
  if (!Array.isArray(gids) || gids.length === 0) {
    throw new Error('任务列表不能为空');
  }
  if (gids.length > 500) {
    throw new Error('单次最多处理 500 个任务');
  }

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  aria2Logger.info('[Aria2-Server] 批量删除任务:', { gids, deleteFiles });

  const results: BatchDeleteFilesResponse['results'] = [];
  let deletedFileCount = 0;

  for (const gid of gids) {
    try {
      let deletedFiles = 0;
      let dir = '';
      let status = '';
      let filePaths: string[] = [];

      // 先读取任务信息和文件路径，再释放任务，避免记录移除后无法获取路径
      if (deleteFiles) {
        const task = (await client.fetchTaskItem({
          gid,
          keys: ['dir', 'status'],
        })) as { dir?: string; status?: string } | undefined;
        dir = task?.dir ?? '';
        status = task?.status ?? '';
        const files = (await client.getTaskFiles({ gid })) as Array<{
          path?: string;
        }>;
        filePaths = files
          .map((file) => file.path ?? '')
          .filter((file) => file.length > 0);
      }

      // 先让引擎释放文件句柄，再删除本地文件
      try {
        if (status === 'active' || status === 'waiting' || status === 'paused') {
          await client.removeTask({ gid });
        } else {
          await client.removeTaskResult(gid);
        }
      } catch {
        try {
          await client.removeTask({ gid });
        } catch {
          await client.removeTaskResult(gid);
        }
      }

      if (deleteFiles && dir) {
        deletedFiles = deleteTaskFiles(dir, filePaths);
      }

      // 清理已停止记录，避免列表残留 removed 项
      try {
        await client.removeTaskResult(gid);
      } catch {
        // 记录可能已被移除，忽略
      }

      deletedFileCount += deletedFiles;
      results.push({ gid, success: true, deletedFiles, error: '' });
    } catch (err) {
      results.push({
        gid,
        success: false,
        deletedFiles: 0,
        error: (err as Error).message,
      });
    }
  }

  const response: BatchDeleteFilesResponse = {
    results,
    totalCount: gids.length,
    successCount: results.filter((item) => item.success).length,
    failedCount: results.filter((item) => !item.success).length,
    deletedFileCount,
  };

  Aria2Monitor.notifyNotificationsChanged();
  aria2Logger.info('[Aria2-Server] 批量删除任务完成');

  return response;
}
