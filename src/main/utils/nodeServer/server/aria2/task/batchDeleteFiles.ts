import { existsSync, lstatSync, rmSync } from 'node:fs';
import { isAbsolute, relative, resolve, dirname } from 'node:path';
import { shell } from 'electron';
import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { Aria2Monitor } from '../../../../aria2/monitor/Aria2Monitor';

/** 文件删除方式 */
type FileDeletionMode = 'trash' | 'permanent';

/** 文件删除结果 */
interface FileDeleteResult {
  /** 已删除文件数 */
  deleted: number;
  /** 删除失败文件数 */
  failed: number;
  /** 首个失败原因 */
  error: string;
}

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
 * 清理 aria2 续传控制文件
 * 控制文件属于下载中间态，永久删除避免残留
 * @param target 已删除的下载文件路径
 */
const removeSidecarFile = (target: string): void => {
  const sidecar = `${target}.aria2`;
  if (!existsSync(sidecar)) {
    return;
  }
  try {
    rmSync(sidecar, { force: true });
  } catch {
    // info 控制文件清理失败不影响主文件删除结果
  }
};

/**
 * 删除任务对应的本地文件
 * @param dir 任务目录
 * @param filePaths 文件路径列表
 * @param mode 删除方式
 * @returns 删除结果
 */
const deleteTaskFiles = async (
  dir: string,
  filePaths: string[],
  mode: FileDeletionMode,
): Promise<FileDeleteResult> => {
  if (!dir || !isAbsolute(dir)) {
    throw new Error('任务目录无效，已跳过文件删除');
  }

  const root = resolve(dir);
  const result: FileDeleteResult = { deleted: 0, failed: 0, error: '' };

  for (const filePath of filePaths) {
    // info aria2 返回的路径用正斜杠，回收站 API 只认系统分隔符，必须先归一化
    const target = isAbsolute(filePath)
      ? resolve(filePath)
      : resolve(root, filePath);
    if (!isInsideDirectory(target, root)) {
      continue;
    }
    if (!existsSync(target)) {
      continue;
    }

    let isDirectory = false;
    try {
      isDirectory = lstatSync(target).isDirectory();
    } catch {
      continue;
    }
    if (isDirectory) {
      continue;
    }

    try {
      if (mode === 'trash') {
        // 优先移入系统回收站，避免误删无法恢复
        await shell.trashItem(target);
      } else {
        rmSync(target, { force: true });
      }
      result.deleted += 1;
    } catch (err) {
      // info 文件已被其它进程删除时按成功处理，避免任务已移除却报删除失败
      if (!existsSync(target)) {
        result.deleted += 1;
        removeSidecarFile(target);
        continue;
      }
      result.failed += 1;
      result.error ||= (err as Error).message;
      continue;
    }

    removeSidecarFile(target);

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
  }

  return result;
};

/**
 * 从引擎移除任务记录
 * 已结束任务删除结果记录，进行中任务先停止再删除记录
 * @param gid 任务标识
 * @param status 任务状态
 */
const removeTaskFromEngine = async (
  client: NonNullable<typeof Aria2Application.engineClient>,
  gid: string,
  status: string,
) => {
  const finished =
    status === 'complete' || status === 'error' || status === 'removed';
  const primary = finished
    ? () => client.removeTaskResult(gid)
    : () => client.removeTask({ gid });
  const fallback = finished
    ? () => client.removeTask({ gid })
    : () => client.removeTaskResult(gid);

  try {
    await primary();
  } catch (primaryError) {
    try {
      await fallback();
    } catch (fallbackError) {
      const primaryMessage = (primaryError as Error).message;
      const fallbackMessage = (fallbackError as Error).message;
      throw new Error(
        `移除任务失败：${primaryMessage || fallbackMessage || '未知错误'}`,
      );
    }
  }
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

  const deletionMode = Aria2Application.configManager?.getUserConfig(
    'file-deletion-mode',
    'trash',
  ) as FileDeletionMode;

  aria2Logger.info('[Aria2-Server] 批量删除任务:', {
    gids,
    deleteFiles,
    deletionMode,
  });

  const results: BatchDeleteFilesResponse['results'] = [];
  let deletedFileCount = 0;

  for (const gid of gids) {
    try {
      let deletedFiles = 0;
      let dir = '';
      let filePaths: string[] = [];

      // 读取任务状态与文件路径，移除记录后无法再获取
      const task = (await client.fetchTaskItem({
        gid,
        keys: ['dir', 'status'],
      })) as { dir?: string; status?: string } | undefined;
      dir = task?.dir ?? '';
      const status = task?.status ?? '';

      if (deleteFiles) {
        const files = (await client.getTaskFiles({ gid })) as Array<{
          path?: string;
        }>;
        filePaths = files
          .map((file) => file.path ?? '')
          .filter((file) => file.length > 0);
      }

      // 必须先确认引擎移除成功，再删除本地文件
      await removeTaskFromEngine(client, gid, status);

      if (deleteFiles && dir) {
        const fileResult = await deleteTaskFiles(
          dir,
          filePaths,
          deletionMode === 'permanent' ? 'permanent' : 'trash',
        );
        deletedFiles = fileResult.deleted;
        deletedFileCount += deletedFiles;
        if (fileResult.failed > 0) {
          results.push({
            gid,
            success: false,
            deletedFiles,
            error: `任务已移除，但 ${fileResult.failed} 个文件删除失败：${fileResult.error}`,
          });
          continue;
        }
      }

      // 清理已停止记录，避免列表残留 removed 项
      try {
        await client.removeTaskResult(gid);
      } catch {
        // 记录可能已被移除，忽略
      }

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
