import { useMemo } from 'react';
import { useAIKnowledgeList } from '../../../../../../../apis/ai/knowledge';
import { toKnowledgeBase, type AdapterKnowledgeBase } from './types';

export function useKnowledgeBases(): { bases: AdapterKnowledgeBase[]; isLoading: boolean } {
  const pageResult = useAIKnowledgeList({ page: 1, pageSize: 100 });
  // usePageRequest 返回 readonly 元组，首项包含 data、loading、pagination
  const state = pageResult[0];
  const list = state?.data?.list as Array<{ id: number; name: string }> | undefined;
  // info 按原始列表引用缓存转换结果，避免每次渲染返回新数组导致下游 useEffect 死循环
  const bases = useMemo(() => (list ?? []).map(toKnowledgeBase), [list]);
  return { bases, isLoading: state?.loading ?? false };
}
