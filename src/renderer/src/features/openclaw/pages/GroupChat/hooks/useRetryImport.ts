/**
 * 仓库导入重试 Hook
 * 管理失败项重试逻辑，从useRepoImport拆分
 */
import { useCallback } from 'react';
import { useRoleBatchCreate } from '../../../apis/groupChat';
import { useRepoImportStore } from '../stores/repoImportStore';
import type { ParsedAgentDefinition } from '../types/repoImport';
import { mapToCreateRoleParams } from '../utils/repoImportUtils';

/* 重试条目 */
interface RetryEntry {
  /* Agent定义（优先使用编辑后的数据） */
  agent: ParsedAgentDefinition;
  /* 在scanResult.agents中的全局索引 */
  globalIndex: number;
  /* 在importProgress.items中的进度索引 */
  progressIndex: number;
}

/**
 * 仓库导入重试Hook
 */
export function useRetryImport(): {
  /* 重试失败的项 */
  retryFailed: () => Promise<void>;
} {
  const [, fetchBatchCreate] = useRoleBatchCreate();

  const scanResult = useRepoImportStore((s) => s.scanResult);
  const editedAgents = useRepoImportStore((s) => s.editedAgents);
  const setImporting = useRepoImportStore((s) => s.setImporting);
  const setImportProgress = useRepoImportStore((s) => s.setImportProgress);
  const setError = useRepoImportStore((s) => s.setError);

  /* 重试失败的项 */
  const retryFailed = useCallback(async () => {
    /* 从store读取最新进度（避免闭包问题） */
    const currentProgress = useRepoImportStore.getState().importProgress;
    if (!scanResult || !currentProgress) {
      return;
    }

    /* 筛选出失败的项，使用agentIndex定位进度索引（避免indexOf引用比较问题） */
    const retryEntries: RetryEntry[] = [];
    currentProgress.items.forEach((item, progressIndex) => {
      if (item.status === 'failed' && item.agentIndex !== undefined) {
        const original = scanResult.agents[item.agentIndex];
        if (original) {
          retryEntries.push({
            agent: editedAgents[String(item.agentIndex)] ?? original,
            globalIndex: item.agentIndex,
            progressIndex,
          });
        }
      }
    });

    if (retryEntries.length === 0) {
      return;
    }

    setImporting(true);

    /* 将失败项状态重置为importing */
    setImportProgress((prev) => {
      if (!prev) {
        return prev;
      }
      const items = [...prev.items];
      for (const entry of retryEntries) {
        items[entry.progressIndex] = {
          ...items[entry.progressIndex],
          status: 'importing' as const,
          reason: undefined,
        };
      }
      return { ...prev, items };
    });

    try {
      /* 将重试的Agent转换为创建参数 */
      const roles = retryEntries.map((entry) =>
        mapToCreateRoleParams(entry.agent),
      );

      /* 调用批量创建API */
      const res = await fetchBatchCreate({ data: { roles } });

      if (res?.data?.success && res.data.data) {
        const {
          created,
          failed: newFailed,
          skippedCount,
          skipReason,
        } = res.data.data;

        const createdNames = new Set(created.map((r) => r.name));
        const failedMap = new Map<string, string>();
        for (const f of newFailed) {
          failedMap.set(f.name, f.reason);
        }

        /* 更新重试项的进度 */
        setImportProgress((prev) => {
          if (!prev) {
            return prev;
          }
          const items = [...prev.items];
          for (const entry of retryEntries) {
            /* 名称匹配与后端 data.name.trim() 一致 */
            const matchName = entry.agent.name.trim().slice(0, 20).trim();
            if (createdNames.has(matchName)) {
              items[entry.progressIndex] = {
                ...items[entry.progressIndex],
                status: 'success' as const,
                reason: undefined,
              };
            } else if (failedMap.has(matchName)) {
              items[entry.progressIndex] = {
                ...items[entry.progressIndex],
                status: 'failed' as const,
                reason: failedMap.get(matchName),
              };
            } else {
              items[entry.progressIndex] = {
                ...items[entry.progressIndex],
                status: 'skipped' as const,
                reason: skipReason || '角色数量超限',
              };
            }
          }
          return { ...prev, items };
        });

        if (skippedCount > 0 && skipReason) {
          setError(skipReason);
        }
      } else {
        /* 重试整体失败 */
        const errorMsg = res?.data?.error?.message || '重试创建失败';
        setImportProgress((prev) => {
          if (!prev) {
            return prev;
          }
          const items = [...prev.items];
          for (const entry of retryEntries) {
            items[entry.progressIndex] = {
              ...items[entry.progressIndex],
              status: 'failed' as const,
              reason: errorMsg,
            };
          }
          return { ...prev, items };
        });
        setError(errorMsg);
      }
    } catch (err) {
      /* 异常情况 */
      const errorMsg = err instanceof Error ? err.message : String(err);
      setImportProgress((prev) => {
        if (!prev) {
          return prev;
        }
        const items = [...prev.items];
        for (const entry of retryEntries) {
          items[entry.progressIndex] = {
            ...items[entry.progressIndex],
            status: 'failed' as const,
            reason: errorMsg,
          };
        }
        return { ...prev, items };
      });
      setError(errorMsg);
    } finally {
      setImporting(false);
    }
  }, [
    scanResult,
    editedAgents,
    fetchBatchCreate,
    setImporting,
    setImportProgress,
    setError,
  ]);

  return { retryFailed };
}
