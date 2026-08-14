// info 编码 CLI 供应商排序/过滤 hook
// info 支持供应商排序 hook（虚拟条目置前 + 按 sortIndex 升序）
import { useCallback, useMemo, useState } from 'react';
import type { ProviderAccount } from '../../../../../../../features/openclaw/lib/providers';
import type { CodeCliId, CodeCliToolState } from '../../../../../../../../../shared/types/codeCli';

// info hook 入参
interface UseSortedSupportedProvidersOptions {
  providers: ProviderAccount[];
  currentToolState: CodeCliToolState;
  selectedCliTool: CodeCliId;
  filterProviders: (providers: ProviderAccount[]) => ProviderAccount[];
  reorderProviders: (providerIds: string[]) => Promise<void>;
  onReorderError: (error: unknown) => void;
  // info 页面级虚拟条目（own-login / 本地网关），置于真实供应商之前，参与排序但不经过 filterProviders
  prependedProviders?: ProviderAccount[];
}

/** 编码 CLI 供应商排序/过滤 hook */
export function useSortedSupportedProviders({
  providers,
  currentToolState,
  selectedCliTool,
  filterProviders,
  reorderProviders,
  onReorderError,
  prependedProviders,
}: UseSortedSupportedProvidersOptions): {
  supportedProviders: ProviderAccount[];
  onReorder: (nextProviders: ProviderAccount[]) => Promise<void>;
} {
  // info 乐观排序（拖拽立即生效，持久化失败时回滚）
  const [optimisticProviderOrder, setOptimisticProviderOrder] = useState<{
    toolId: CodeCliId;
    ids: string[];
  } | null>(null);

  // info 过滤后按 sortIndex 升序排列（虚拟条目置于前部，无 sortIndex 保持原序）
  const supportedProviders = useMemo(() => {
    const filtered = prependedProviders?.length
      ? [...prependedProviders, ...filterProviders(providers)]
      : filterProviders(providers);
    const entries = new Map(Object.entries(currentToolState.providers));
    // info 虚拟条目（own-login / 网关）恒置前，即便无 sortIndex 也不被真实供应商挤到后面
    const prependedIds = new Set((prependedProviders ?? []).map((provider) => provider.id));
    const baseSorted = [...filtered]
      .map((provider, index) => ({
        provider,
        index,
        sortIndex: entries.get(provider.id)?.sortIndex,
      }))
      .sort((a, b) => {
        const aPrep = prependedIds.has(a.provider.id) ? 1 : 0;
        const bPrep = prependedIds.has(b.provider.id) ? 1 : 0;
        if (aPrep !== bPrep) return bPrep - aPrep;
        if (a.sortIndex !== undefined && b.sortIndex !== undefined && a.sortIndex !== b.sortIndex) {
          return a.sortIndex - b.sortIndex;
        }
        if (a.sortIndex !== undefined && b.sortIndex === undefined) return -1;
        if (a.sortIndex === undefined && b.sortIndex !== undefined) return 1;
        return a.index - b.index;
      })
      .map(({ provider }) => provider);

    const orderedIds =
      optimisticProviderOrder?.toolId === selectedCliTool ? optimisticProviderOrder.ids : null;
    if (!orderedIds) return baseSorted;

    const optimisticIndex = new Map(orderedIds.map((id, index) => [id, index]));
    const stableIndex = new Map(baseSorted.map((provider, index) => [provider.id, index]));
    return [...baseSorted].sort((a, b) => {
      const ai = optimisticIndex.get(a.id);
      const bi = optimisticIndex.get(b.id);
      if (ai !== undefined && bi !== undefined) return ai - bi;
      if (ai !== undefined) return -1;
      if (bi !== undefined) return 1;
      return (stableIndex.get(a.id) ?? 0) - (stableIndex.get(b.id) ?? 0);
    });
  }, [
    filterProviders,
    providers,
    currentToolState,
    optimisticProviderOrder,
    selectedCliTool,
    prependedProviders,
  ]);

  // info 拖拽排序：先乐观更新，持久化失败则回滚并上报错误
  const handleReorder = useCallback(
    async (nextProviders: ProviderAccount[]) => {
      const orderedIds = nextProviders.map((p) => p.id);
      setOptimisticProviderOrder({ toolId: selectedCliTool, ids: orderedIds });
      try {
        await reorderProviders(orderedIds);
      } catch (error) {
        setOptimisticProviderOrder(null);
        onReorderError(error);
        throw error;
      }
    },
    [onReorderError, reorderProviders, selectedCliTool],
  );

  return {
    supportedProviders,
    onReorder: handleReorder,
  };
}
