import { useAIKnowledgeList } from '../../../../../../../apis/ai/knowledge';
import { toKnowledgeBase, type AdapterKnowledgeBase } from './types';

export function useKnowledgeBases(): { bases: AdapterKnowledgeBase[]; isLoading: boolean } {
  const pageResult = useAIKnowledgeList({ page: 1, pageSize: 100 });
  // usePageRequest 返回 readonly 元组，首项包含 data、loading、pagination
  const state = pageResult[0];
  const list = state?.data?.list as Array<{ id: number; name: string }> | undefined;
  const bases = (list ?? []).map(toKnowledgeBase);
  return { bases, isLoading: state?.loading ?? false };
}