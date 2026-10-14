import { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

import type { KnowledgeSearchOutputItem } from '../../../../main/utils/ai/tools/repository/KnowledgeSearchService';
import type { AIKnowledgeCreateRequest } from '../../../../main/utils/nodeServer/server/ai/knowledge/create';
import type { AIKnowledgeEditRequest } from '../../../../main/utils/nodeServer/server/ai/knowledge/edit';
import type { AIKnowledgeModel } from '../../../../main/utils/nodeServer/types/ai/knowledgeType';
import type { AIKnowledgeItem, AIKnowledgeChunk } from '../../../../main/utils/nodeServer/types/ai/knowledgeType';
import { usePageRequest } from '../../hooks/usePageRequest';
import { KnexQueryReturn } from '../../../../main/utils/sqlite3/knex';
import type { AIKnowledgeItemStats } from '../../../../main/utils/nodeServer/server/ai/knowledge/itemStats';
import type { AIKnowledgeHealthResponse } from '../../../../main/utils/nodeServer/server/ai/knowledge/health';

export type {
  AIKnowledgeCreateRequest,
  AIKnowledgeEditRequest,
  AIKnowledgeModel,
  AIKnowledgeItem,
  AIKnowledgeChunk,
};

export type AIKnowledgeListRequest = {
  page: number;
  pageSize: number;
  name?: string;
  groupId?: string;
};

export type AIKnowledgeDelRequest = { id: number };

export const useAIKnowledgeCreate = (initConfig: AIKnowledgeCreateRequest) =>
  useRequest<AIKnowledgeModel, AIKnowledgeCreateRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeCreate,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

export const useAIKnowledgeList = (initConfig?: AIKnowledgeListRequest) =>
  usePageRequest<KnexQueryReturn<AIKnowledgeModel>, AIKnowledgeListRequest>({
    url: NodeIPCServerUrl.AIKnowledgeList,
    method: 'post',
    data: initConfig || {
      page: 1,
      pageSize: 20,
    },
  });

// 获取知识库详情
export const useAIKnowledgeDetail = (id: number) =>
  useRequest<AIKnowledgeModel, { id: number }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeDetail,
      method: 'post',
      data: { id },
    },
    {
      manual: true,
    },
  );

// 更新知识库
export const useAIKnowledgeEdit = (initConfig: AIKnowledgeEditRequest) =>
  useRequest<void, AIKnowledgeEditRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeEdit,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

export const useAIKnowledgeDel = (initConfig: AIKnowledgeDelRequest) =>
  useRequest<void, AIKnowledgeDelRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeDel,
      method: 'post',
      data: initConfig,
    },
    {
      manual: true,
    },
  );

// info 知识项列表（分页）
export type AIKnowledgeItemListRequest = {
  baseId: number;
  page?: number;
  pageSize?: number;
};

export const useAIKnowledgeItemList = (initConfig?: AIKnowledgeItemListRequest) =>
  usePageRequest<
    KnexQueryReturn<AIKnowledgeItem>,
    AIKnowledgeItemListRequest
  >({
    url: NodeIPCServerUrl.AIKnowledgeItemList,
    method: 'post',
    data: initConfig || { baseId: 0, page: 1, pageSize: 20 },
  });

// info 知识块列表
export type AIKnowledgeChunkListRequest = {
  itemId: string;
  page?: number;
  pageSize?: number;
};

export type AIKnowledgeChunkListResponse = {
  chunks: AIKnowledgeChunk[];
  total: number;
  page: number;
  pageSize: number;
};

export const useAIKnowledgeChunkList = (initConfig?: AIKnowledgeChunkListRequest) =>
  useRequest<AIKnowledgeChunkListResponse, AIKnowledgeChunkListRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeChunkList,
      method: 'post',
      data: initConfig,
    },
    { manual: true },
  );

// info 重新索引
export const useAIKnowledgeReindex = () =>
  useRequest<AIKnowledgeScanDirectoryResponse, { baseId: number }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeReindex,
      method: 'post',
    },
    { manual: true },
  );

// info 知识项统计
export const useAIKnowledgeItemStats = (baseId: number) =>
  useRequest<AIKnowledgeItemStats, { baseId: number }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeItemStats,
      method: 'post',
      data: { baseId },
    },
    { manual: true },
  );

// info 添加 URL/笔记知识项
export type AIKnowledgeItemAddRequest = {
  baseId: number;
  source: KnowledgeItemSourceType;
  name: string;
  url?: string;
  noteContent?: string;
};

import type { KnowledgeItemSourceType } from '../../../../main/utils/nodeServer/types/ai/knowledgeType';

export const useAIKnowledgeItemAdd = () =>
  useRequest<AIKnowledgeItem, AIKnowledgeItemAddRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeItemAdd,
      method: 'post',
    },
    { manual: true },
  );

// info 导入本地文件为知识项
export type AIKnowledgeItemAddFileRequest = {
  baseId: number;
  name: string;
  // info 拖拽文件的绝对路径（Electron 渲染进程 File.path）
  filePath: string;
};

export const useAIKnowledgeItemAddFile = () =>
  useRequest<AIKnowledgeItem, AIKnowledgeItemAddFileRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeItemAddFile,
      method: 'post',
    },
    { manual: true },
  );

// info 触发知识库目录扫描
export type AIKnowledgeScanDirectoryResponse = { jobId: string };

export const useAIKnowledgeScanDirectory = () =>
  useRequest<AIKnowledgeScanDirectoryResponse, { baseId: number }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeScanDirectory,
      method: 'post',
    },
    { manual: true },
  );

// info 知识库恢复
export const useAIKnowledgeRestore = () =>
  useRequest<AIKnowledgeModel, { sourceBaseId: number; name?: string }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeRestore,
      method: 'post',
    },
    { manual: true },
  );

// info 冲突检测
export type ConflictDetectRequest = {
  baseId: number;
  items: Array<{
    name: string;
    sourceType: KnowledgeItemSourceType;
    strategy: 'rename' | 'detect' | 'replace';
  }>;
};

export type ConflictDetectResult = {
  conflicts: Array<{
    existingName: string;
    sourceType: KnowledgeItemSourceType;
    strategy: 'rename' | 'detect' | 'replace';
  }>;
  resolved: Array<{
    originalName: string;
    resolvedName: string;
    action: 'rename' | 'replace' | 'skipped';
  }>;
};

export const useAIKnowledgeConflictDetect = () =>
  useRequest<ConflictDetectResult, ConflictDetectRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeConflictDetect,
      method: 'post',
    },
    { manual: true },
  );

// info 知识项删除
export type AIKnowledgeItemDelRequest = {
  id: string;
  baseId: number;
};

export const useAIKnowledgeItemDel = () =>
  useRequest<void, AIKnowledgeItemDelRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeItemDel,
      method: 'post',
    },
    { manual: true },
  );

// info 知识项批量删除
export type AIKnowledgeItemBatchDelRequest = {
  baseId: number;
  itemIds: string[];
};

export type AIKnowledgeItemBatchDelResponse = {
  successCount: number;
  failedCount: number;
  failedIds: string[];
};

export const useAIKnowledgeItemBatchDel = () =>
  useRequest<AIKnowledgeItemBatchDelResponse, AIKnowledgeItemBatchDelRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeItemBatchDel,
      method: 'post',
    },
    { manual: true },
  );

// info 知识项批量重新索引
export type AIKnowledgeItemBatchReindexRequest = {
  baseId: number;
  itemIds: string[];
};

export type AIKnowledgeItemBatchReindexResponse = {
  successCount: number;
  failedCount: number;
  failedIds: string[];
};

export const useAIKnowledgeItemBatchReindex = () =>
  useRequest<
    AIKnowledgeItemBatchReindexResponse,
    AIKnowledgeItemBatchReindexRequest
  >(
    {
      url: NodeIPCServerUrl.AIKnowledgeItemBatchReindex,
      method: 'post',
    },
    { manual: true },
  );

// info 知识库分组
export interface KnowledgeGroup {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export const useAIKnowledgeGroupList = () =>
  useRequest<KnowledgeGroup[], void>(
    {
      url: NodeIPCServerUrl.AIKnowledgeGroupList,
      method: 'post',
    },
    { manual: true },
  );

export const useAIKnowledgeGroupCreate = () =>
  useRequest<KnowledgeGroup, { name: string }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeGroupCreate,
      method: 'post',
    },
    { manual: true },
  );

export const useAIKnowledgeGroupRename = () =>
  useRequest<void, { id: string; name: string }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeGroupRename,
      method: 'post',
    },
    { manual: true },
  );

export const useAIKnowledgeGroupDelete = () =>
  useRequest<void, { id: string }>(
    {
      url: NodeIPCServerUrl.AIKnowledgeGroupDelete,
      method: 'post',
    },
    { manual: true },
  );

// info 知识库搜索
export const useAIKnowledgeSearch = () =>
  useRequest<
    KnowledgeSearchOutputItem[],
    { query: string; knowledgeBaseId: number; queryVector?: number[]; topK?: number }
  >(
    {
      url: NodeIPCServerUrl.AIKnowledgeSearch,
      method: 'post',
    },
    { manual: true },
  );

// info 任务进度数据类型
export interface JobProgressData {
  jobId: string;
  type: string;
  baseId: number;
  itemId?: string;
  status: string;
  progress: number;
  message?: string;
  updatedAt: number;
}

// info 轮询知识库任务进度
// info 当 baseId 有活跃索引任务时，自适应轮询进度
// info 初始 1s 间隔，无进展时逐步增加到 2s、3s
// info 返回当前进度列表，以及是否正在运行中
export const useAIKnowledgeProgress = (baseId: number, enabled: boolean) => {
  const [progressList, setProgressList] = useState<JobProgressData[]>([]);
  const [loading, setLoading] = useState(false);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const prevProgressRef = useRef<string>('');

  const fetchProgress = useCallback(async () => {
    try {
      setLoading(true);
      const response = await axios.post(
        NodeIPCServerUrl.AIKnowledgeProgress,
        { baseId },
      );
      const result = response.data as { code: number; data: JobProgressData[] };
      if (result.code === 200) {
        const data = result.data || [];
        setProgressList(data);

        // info 检查是否有活跃进度
        const hasActive = data.some(
          (p) => p.progress < 100 && p.status !== 'failed' && p.status !== 'cancelled',
        );

        // info 无活跃进度时停止轮询
        if (!hasActive && pollingRef.current) {
          clearInterval(pollingRef.current);
          pollingRef.current = null;
        }
      }
    } catch (_err) {
      // info 静默失败，继续轮询
    } finally {
      setLoading(false);
    }
  }, [baseId]);

  useEffect(() => {
    if (!enabled || !baseId) {
      // info 清理轮询
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
      setProgressList([]);
      return;
    }

    // info 立即执行一次
    fetchProgress();

    // info 自适应轮询：初始 1s，无进展逐步增加到 2s、3s
    let currentInterval = 1000;
    prevProgressRef.current = '';

    pollingRef.current = setInterval(async () => {
      await fetchProgress();

      // info 检查是否有活跃进度
      setProgressList((prev) => {
        const currentStr = JSON.stringify(prev);
        if (currentStr === prevProgressRef.current) {
          // info 进度无变化，逐步增加轮询间隔（最大 3s）
          if (currentInterval < 3000) {
            currentInterval = Math.min(currentInterval + 1000, 3000);
          }
        } else {
          // info 进度有变化，重置为 1s
          currentInterval = 1000;
        }
        prevProgressRef.current = currentStr;

        // info 动态调整轮询间隔
        if (pollingRef.current) {
          clearInterval(pollingRef.current);
          pollingRef.current = setInterval(fetchProgress, currentInterval);
        }

        return prev;
      });
    }, currentInterval);

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [enabled, baseId, fetchProgress]);

  // info 检查是否有活跃进度（progress < 100 且未失败）
  const hasActive = progressList.some(
    (p) => p.progress < 100 && p.status !== 'failed' && p.status !== 'cancelled',
  );

  return { progressList, loading, hasActive };
};

// info 查询单个知识项的嵌入进度
// info 通过 API 实时获取指定知识项的当前索引进度
export const useAIKnowledgeItemProgress = (
  baseId: number,
  itemId: string,
  enabled: boolean,
) => {
  const [progress, setProgress] = useState<JobProgressData | null>(null);
  const [loading, setLoading] = useState(false);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchItemProgress = useCallback(async () => {
    if (!baseId || !itemId) return;
    try {
      setLoading(true);
      const response = await axios.post(
        NodeIPCServerUrl.AIKnowledgeItemProgress,
        { baseId, itemId },
      );
      const result = response.data as {
        code: number;
        data: JobProgressData | null;
      };
      if (result.code === 200) {
        setProgress(result.data);
      }
    } catch (_err) {
      // info 静默失败
    } finally {
      setLoading(false);
    }
  }, [baseId, itemId]);

  useEffect(() => {
    if (!enabled || !baseId || !itemId) {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
      setProgress(null);
      return;
    }

    // info 立即执行一次
    fetchItemProgress();

    // info 每 2 秒轮询一次
    pollingRef.current = setInterval(fetchItemProgress, 2000);

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [enabled, baseId, itemId, fetchItemProgress]);

  return { progress, loading };
};

// info 知识库 OCR 图片识别
export type AIKnowledgeOcrRequest = {
  baseId: number;
};

export type AIKnowledgeOcrResponse = {
  message: string;
  processed: number;
};

export const useAIKnowledgeOcr = () =>
  useRequest<AIKnowledgeOcrResponse, AIKnowledgeOcrRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeOcr,
      method: 'post',
    },
    { manual: true },
  );

// info 知识库索引健康检查 / 一键修复
export type AIKnowledgeHealthRequest = {
  baseId: number;
  repair?: boolean;
};

export const useAIKnowledgeHealth = () =>
  useRequest<AIKnowledgeHealthResponse, AIKnowledgeHealthRequest>(
    {
      url: NodeIPCServerUrl.AIKnowledgeHealth,
      method: 'post',
    },
    { manual: true },
  );
