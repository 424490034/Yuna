// info 知识项、知识块与索引任务 API
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type {
  KnowledgeBatchResult,
  KnowledgeChunkListResult,
  KnowledgeConflictDetectResult,
  KnowledgeConflictItem,
  KnowledgeItem,
  KnowledgeItemAddFileRequest,
  KnowledgeItemAddRequest,
  KnowledgeItemListRequest,
  KnowledgeItemListResult,
  KnowledgeItemStats,
} from './knowledgeTypes';

/** 知识项分页列表 */
export const useKnowledgeItemList = () =>
  useRequest<KnowledgeItemListResult, KnowledgeItemListRequest>(
    { url: NodeIPCServerUrl.AIKnowledgeItemList, method: 'post' },
    { manual: true },
  );

/** 知识块分页列表 */
export const useKnowledgeChunkList = () =>
  useRequest<
    KnowledgeChunkListResult,
    { itemId: string; page?: number; pageSize?: number }
  >(
    { url: NodeIPCServerUrl.AIKnowledgeChunkList, method: 'post' },
    { manual: true },
  );

/** 添加 URL 或笔记知识项 */
export const useKnowledgeItemAdd = () =>
  useRequest<KnowledgeItem, KnowledgeItemAddRequest>(
    { url: NodeIPCServerUrl.AIKnowledgeItemAdd, method: 'post' },
    { manual: true },
  );

/** 导入本地文件知识项 */
export const useKnowledgeItemAddFile = () =>
  useRequest<KnowledgeItem, KnowledgeItemAddFileRequest>(
    { url: NodeIPCServerUrl.AIKnowledgeItemAddFile, method: 'post' },
    { manual: true },
  );

/** 触发知识库目录扫描 */
export const useKnowledgeScanDirectory = () =>
  useRequest<{ jobId: string }, { baseId: number }>(
    { url: NodeIPCServerUrl.AIKnowledgeScanDirectory, method: 'post' },
    { manual: true },
  );

/** 重建知识库索引 */
export const useKnowledgeReindex = () =>
  useRequest<{ jobId: string }, { baseId: number }>(
    { url: NodeIPCServerUrl.AIKnowledgeReindex, method: 'post' },
    { manual: true },
  );

/** 知识项状态统计 */
export const useKnowledgeItemStats = () =>
  useRequest<KnowledgeItemStats, { baseId: number }>(
    { url: NodeIPCServerUrl.AIKnowledgeItemStats, method: 'post' },
    { manual: true },
  );

/** 删除单个知识项 */
export const useKnowledgeItemDelete = () =>
  useRequest<void, { id: string; baseId: number }>(
    { url: NodeIPCServerUrl.AIKnowledgeItemDel, method: 'post' },
    { manual: true },
  );

/** 批量删除知识项 */
export const useKnowledgeItemBatchDelete = () =>
  useRequest<KnowledgeBatchResult, { baseId: number; itemIds: string[] }>(
    { url: NodeIPCServerUrl.AIKnowledgeItemBatchDel, method: 'post' },
    { manual: true },
  );

/** 批量重新索引知识项 */
export const useKnowledgeItemBatchReindex = () =>
  useRequest<KnowledgeBatchResult, { baseId: number; itemIds: string[] }>(
    { url: NodeIPCServerUrl.AIKnowledgeItemBatchReindex, method: 'post' },
    { manual: true },
  );

/** 来源冲突检测/解决 */
export const useKnowledgeConflictDetect = () =>
  useRequest<
    KnowledgeConflictDetectResult,
    { baseId: number; items: KnowledgeConflictItem[] }
  >(
    { url: NodeIPCServerUrl.AIKnowledgeConflictDetect, method: 'post' },
    { manual: true },
  );

/** 知识库图片 OCR */
export const useKnowledgeOcr = () =>
  useRequest<{ message: string; processed: number }, { baseId: number }>(
    { url: NodeIPCServerUrl.AIKnowledgeOcr, method: 'post' },
    { manual: true },
  );
