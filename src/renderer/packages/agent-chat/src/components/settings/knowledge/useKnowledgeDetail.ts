// info 知识库详情数据与索引动作（详情 / 统计 / 健康 / 动作刷新）
import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import {
  useKnowledgeBaseDetail,
  useKnowledgeHealth,
} from '../../../apis/knowledgeBase';
import {
  useKnowledgeItemStats,
  useKnowledgeOcr,
  useKnowledgeReindex,
  useKnowledgeScanDirectory,
} from '../../../apis/knowledgeItem';
import type {
  KnowledgeBaseModel,
  KnowledgeHealthResponse,
  KnowledgeItemStats,
} from '../../../apis/knowledgeTypes';

/** 详情 Hook 入参 */
interface UseKnowledgeDetailOptions {
  /** 知识库 ID */
  baseId: number;
  /** 是否打开 */
  open: boolean;
}

/** 详情 Hook 返回值 */
export interface KnowledgeDetailState {
  /** 知识库详情 */
  detail?: KnowledgeBaseModel;
  /** 知识项统计 */
  stats?: KnowledgeItemStats;
  /** 健康响应 */
  health?: KnowledgeHealthResponse;
  /** 初始加载中 */
  loading: boolean;
  /** 当前动作标识 */
  actionLoading: string | null;
  /** 列表刷新信号 */
  refreshKey: number;
  /** 重新加载 */
  reload: () => Promise<void>;
  /** 触发索引动作 */
  runAction: (name: string, action: () => Promise<unknown>, successText: string) => Promise<void>;
  /** 健康修复 */
  repairHealth: () => Promise<void>;
}

/** 知识库详情状态 Hook */
export function useKnowledgeDetail(options: UseKnowledgeDetailOptions): KnowledgeDetailState {
  const { baseId, open } = options;
  const [detail, setDetail] = useState<KnowledgeBaseModel | undefined>();
  const [stats, setStats] = useState<KnowledgeItemStats | undefined>();
  const [health, setHealth] = useState<KnowledgeHealthResponse | undefined>();
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [, fetchDetail] = useKnowledgeBaseDetail();
  const [, fetchStats] = useKnowledgeItemStats();
  const [, fetchHealth] = useKnowledgeHealth();
  const detailRef = useRef(fetchDetail);
  detailRef.current = fetchDetail;
  const statsRef = useRef(fetchStats);
  statsRef.current = fetchStats;
  const healthRef = useRef(fetchHealth);
  healthRef.current = fetchHealth;

  /** 重新拉取全部详情数据 */
  const reload = useCallback(async (): Promise<void> => {
    if (!baseId) return;
    setLoading(true);
    try {
      const [detailRes, statsRes, healthRes] = await Promise.all([
        detailRef.current({ data: { id: baseId } }),
        statsRef.current({ data: { baseId } }),
        healthRef.current({ data: { baseId } }),
      ]);
      setDetail(detailRes?.data);
      setStats(statsRes?.data);
      setHealth(healthRes?.data);
      setRefreshKey((key) => key + 1);
    } finally {
      setLoading(false);
    }
  }, [baseId]);

  useEffect(() => {
    if (open) void reload();
  }, [open, reload]);

  /** 执行索引类动作并刷新 */
  const runAction = useCallback(
    async (name: string, action: () => Promise<unknown>, successText: string): Promise<void> => {
      setActionLoading(name);
      try {
        await action();
        message.success(successText);
        await reload();
      } catch {
        message.error(`${successText}失败`);
      } finally {
        setActionLoading(null);
      }
    },
    [reload],
  );

  /** 健康修复 */
  const repairHealth = useCallback(async (): Promise<void> => {
    setActionLoading('repair');
    try {
      const result = await healthRef.current({ data: { baseId, repair: true } });
      const count = result?.data?.repair?.reindexedItemIds.length ?? 0;
      message.success(count > 0 ? `已触发 ${count} 个知识项重建索引` : '已清理索引残留数据');
      await reload();
    } catch {
      message.error('索引修复失败');
    } finally {
      setActionLoading(null);
    }
  }, [baseId, reload]);

  return {
    detail,
    stats,
    health,
    loading,
    actionLoading,
    refreshKey,
    reload,
    runAction,
    repairHealth,
  };
}

/** 索引动作触发器 */
export interface KnowledgeIndexActions {
  /** OCR */
  ocr: () => Promise<unknown>;
  /** 扫描目录 */
  scan: () => Promise<unknown>;
  /** 重建索引 */
  reindex: () => Promise<unknown>;
}

/** 构建索引动作集合 */
export function useKnowledgeIndexActions(baseId: number): KnowledgeIndexActions {
  const [, triggerReindex] = useKnowledgeReindex();
  const [, triggerScan] = useKnowledgeScanDirectory();
  const [, triggerOcr] = useKnowledgeOcr();
  const reindexRef = useRef(triggerReindex);
  reindexRef.current = triggerReindex;
  const scanRef = useRef(triggerScan);
  scanRef.current = triggerScan;
  const ocrRef = useRef(triggerOcr);
  ocrRef.current = triggerOcr;
  return {
    ocr: () => ocrRef.current({ data: { baseId } }),
    scan: () => scanRef.current({ data: { baseId } }),
    reindex: () => reindexRef.current({ data: { baseId } }),
  };
}
