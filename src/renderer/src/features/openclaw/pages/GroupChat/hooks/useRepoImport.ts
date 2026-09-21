/**
 * 仓库导入 Hook
 * 组合扫描API和批量角色创建API，管理导入流程
 * 使用批量API一次请求完成所有角色创建，减少IPC通信开销
 */
import { useCallback, useMemo } from 'react';
import { useRepoScan, useRoleBatchCreate } from '../../../apis/groupChat';
import { useRepoImportStore } from '../stores/repoImportStore';
import type {
  ImportProgressItem,
  ParsedAgentDefinition,
} from '../types/repoImport';
import { mapToCreateRoleParams } from '../utils/repoImportUtils';
import { useRetryImport } from './useRetryImport';

/** 仓库导入Hook返回值 */
interface UseRepoImportReturn {
  /* 扫描仓库 */
  scanRepo: (
    folderPath: string,
    recursive?: boolean,
    maxDepth?: number,
  ) => Promise<void>;
  /* 导入选中的角色（使用批量API一次请求） */
  importSelected: () => Promise<void>;
  /* 重试失败的项 */
  retryFailed: () => Promise<void>;
  /* 获取选中的Agent列表 */
  selectedAgents: ParsedAgentDefinition[];
  /* 选中的数量 */
  selectedCount: number;
  /* 总数 */
  totalCount: number;
}

/**
 * 仓库导入Hook
 */
export function useRepoImport(): UseRepoImportReturn {
  const [, fetchScan] = useRepoScan();
  const [, fetchBatchCreate] = useRoleBatchCreate();
  const { retryFailed } = useRetryImport();

  const scanResult = useRepoImportStore((s) => s.scanResult);
  const selectedIndices = useRepoImportStore((s) => s.selectedIndices);
  const editedAgents = useRepoImportStore((s) => s.editedAgents);
  const setScanResult = useRepoImportStore((s) => s.setScanResult);
  const setScanning = useRepoImportStore((s) => s.setScanning);
  const setImporting = useRepoImportStore((s) => s.setImporting);
  const setImportProgress = useRepoImportStore((s) => s.setImportProgress);
  const setError = useRepoImportStore((s) => s.setError);

  /* 扫描仓库 */
  const scanRepo = useCallback(
    async (
      folderPath: string,
      recursive: boolean = true,
      maxDepth: number = 3,
    ) => {
      setScanning(true);
      setError(null);
      try {
        const res = await fetchScan({
          data: { folderPath, recursive, maxDepth },
        });
        if (res?.data?.success && res.data.data) {
          setScanResult(res.data.data);
        } else {
          setError(res?.data?.error?.message || '扫描失败');
          setScanResult(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setScanResult(null);
      } finally {
        setScanning(false);
      }
    },
    [fetchScan, setScanResult, setScanning, setError],
  );

  /* 导入选中的角色（批量API） */
  const importSelected = useCallback(async () => {
    if (!scanResult) {
      return;
    }
    /* 收集选中的Agent（带全局索引，优先使用编辑后的数据） */
    const selectedEntries: Array<{
      agent: ParsedAgentDefinition;
      globalIndex: number;
    }> = [];
    scanResult.agents.forEach((original, i) => {
      if (selectedIndices[String(i)]) {
        selectedEntries.push({
          agent: editedAgents[String(i)] ?? original,
          globalIndex: i,
        });
      }
    });
    if (selectedEntries.length === 0) {
      return;
    }
    setImporting(true);

    /* 初始化进度：全部设为importing状态，记录agentIndex */
    const initialItems: ImportProgressItem[] = selectedEntries.map((entry) => ({
      name: entry.agent.name,
      status: 'importing' as const,
      agentIndex: entry.globalIndex,
    }));
    setImportProgress({
      current: 0,
      total: selectedEntries.length,
      items: initialItems,
    });

    try {
      /* 将所有Agent转换为创建参数 */
      const roles = selectedEntries.map((entry) =>
        mapToCreateRoleParams(entry.agent),
      );

      /* 调用批量创建API */
      const res = await fetchBatchCreate({ data: { roles } });

      if (res?.data?.success && res.data.data) {
        const { created, failed, skippedCount, skipReason } = res.data.data;

        /* 构建成功名称集合和失败名称→原因映射 */
        const createdNames = new Set(created.map((r) => r.name));
        const failedMap = new Map<string, string>();
        for (const f of failed) {
          failedMap.set(f.name, f.reason);
        }

        /* 更新每项进度（名称匹配与后端 trim 规则一致） */
        const updatedItems: ImportProgressItem[] = selectedEntries.map(
          (entry) => {
            const matchName = entry.agent.name.trim().slice(0, 20).trim();
            if (createdNames.has(matchName)) {
              return {
                name: entry.agent.name,
                status: 'success' as const,
                agentIndex: entry.globalIndex,
              };
            }
            if (failedMap.has(matchName)) {
              return {
                name: entry.agent.name,
                status: 'failed' as const,
                reason: failedMap.get(matchName),
                agentIndex: entry.globalIndex,
              };
            }
            /* 因数量超限被跳过的项 */
            return {
              name: entry.agent.name,
              status: 'skipped' as const,
              reason: skipReason || '角色数量超限',
              agentIndex: entry.globalIndex,
            };
          },
        );

        setImportProgress({
          current: selectedEntries.length,
          total: selectedEntries.length,
          items: updatedItems,
        });

        if (skippedCount > 0 && skipReason) {
          setError(skipReason);
        }
      } else {
        /* 批量请求整体失败 */
        const errorMsg = res?.data?.error?.message || '批量创建失败';
        setImportProgress({
          current: selectedEntries.length,
          total: selectedEntries.length,
          items: selectedEntries.map((entry) => ({
            name: entry.agent.name,
            status: 'failed' as const,
            reason: errorMsg,
            agentIndex: entry.globalIndex,
          })),
        });
        setError(errorMsg);
      }
    } catch (err) {
      /* 异常情况 */
      const errorMsg = err instanceof Error ? err.message : String(err);
      setImportProgress({
        current: selectedEntries.length,
        total: selectedEntries.length,
        items: selectedEntries.map((entry) => ({
          name: entry.agent.name,
          status: 'failed' as const,
          reason: errorMsg,
          agentIndex: entry.globalIndex,
        })),
      });
      setError(errorMsg);
    } finally {
      setImporting(false);
    }
  }, [
    scanResult,
    selectedIndices,
    editedAgents,
    fetchBatchCreate,
    setImporting,
    setImportProgress,
    setError,
  ]);

  /* 选中的Agent列表 */
  const selectedAgents = useMemo(() => {
    if (!scanResult) {
      return [];
    }
    return scanResult.agents.filter((_, i) => selectedIndices[String(i)]);
  }, [scanResult, selectedIndices]);

  /* 选中数量 */
  const selectedCount = useMemo(() => {
    return Object.values(selectedIndices).filter(Boolean).length;
  }, [selectedIndices]);

  /* 总数 */
  const totalCount = useMemo(() => {
    return scanResult?.agents.length ?? 0;
  }, [scanResult]);

  return {
    scanRepo,
    importSelected,
    retryFailed,
    selectedAgents,
    selectedCount,
    totalCount,
  };
}
