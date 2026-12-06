import { randomUUID } from 'node:crypto';
import { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import type { ReAddMode } from '../../../../aria2/utils/btTask';
import { getTaskSourceRegistry } from '../../../../aria2/taskSourceRegistry';
import type { DownloadTaskGroupMeta } from '../../../../../../shared/download/taskGroup';
import type { ReAddTaskResponse } from './reAddTask';
import { reAddTaskCore } from './reAddTask';

/**
 * 批量重新添加任务请求
 */
export interface BatchReAddTaskRequest {
  /** 任务 GID 列表 */
  gids: string[];
  /** 重加模式 */
  mode: ReAddMode;
  /** 是否显式允许覆盖已有文件 */
  overwrite?: boolean;
  /** 批次模式：继承原批次或整批新建批次 */
  groupMode?: 'inherit' | 'newGroup';
}

/** 单个任务重加结果 */
export interface BatchReAddTaskItemResult {
  /** 原任务 GID */
  gid: string;
  /** 是否成功 */
  success: boolean;
  /** 新任务 GID */
  newGid?: string;
  /** 新任务来源 */
  source?: ReAddTaskResponse['source'];
  /** 失败原因 */
  error?: string;
}

/**
 * 批量重新添加任务响应
 */
export interface BatchReAddTaskResponse {
  /** 逐项结果 */
  results: BatchReAddTaskItemResult[];
  /** 总数 */
  totalCount: number;
  /** 成功数 */
  successCount: number;
  /** 失败数 */
  failedCount: number;
}

type BatchReAddTaskProps = LogicFuncProps<
  BatchReAddTaskRequest,
  BatchReAddTaskResponse
>;

/**
 * 批量重新添加任务
 * 逐项执行 retry/redownload/reseed，单项失败不影响其他任务
 */
export default async function batchReAddTask({
  requestBody,
}: BatchReAddTaskProps): Promise<BatchReAddTaskResponse> {
  const { gids, mode, overwrite, groupMode } = requestBody.body;
  if (!gids || gids.length === 0) {
    throw new Error('任务 GID 列表不能为空');
  }
  if (!['retry', 'redownload', 'reseed'].includes(mode)) {
    throw new Error('不支持的任务重加模式');
  }

  aria2Logger.info('[Aria2-Server] 批量重新添加任务:', {
    count: gids.length,
    mode,
    groupMode,
  });

  // 整批重试时基于首个旧任务生成统一新批次
  const firstEntry = getTaskSourceRegistry().getEntry(gids[0]);
  const groupOverride: DownloadTaskGroupMeta | undefined =
    groupMode === 'newGroup' && firstEntry?.group
      ? {
          ...firstEntry.group,
          id: `dlg_${randomUUID()}`,
          title: `${firstEntry.group.title ?? '下载批次'}（重试）`,
          createdAt: Date.now(),
        }
      : undefined;

  const results: BatchReAddTaskItemResult[] = [];
  // 串行执行，避免同时重建大量任务压垮引擎
  for (const gid of gids) {
    try {
      const result = await reAddTaskCore({
        gid,
        mode,
        overwrite,
        ...(groupMode ? { groupMode } : {}),
        ...(groupOverride ? { groupOverride } : {}),
      });
      results.push({
        gid,
        success: true,
        newGid: result.gid,
        source: result.source,
      });
    } catch (err) {
      results.push({
        gid,
        success: false,
        error: (err as Error).message,
      });
    }
  }

  const successCount = results.filter((item) => item.success).length;
  return {
    results,
    totalCount: results.length,
    successCount,
    failedCount: results.length - successCount,
  };
}
