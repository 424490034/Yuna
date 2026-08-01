// info Composer 知识库作用域 Hook
// info 管理单个 Composer 作用域的知识库可用性、标记解析和选择修剪
// info 基于 Cherry Studio useComposerKnowledgeBaseScope 设计迁移

import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef } from 'react';

// info 知识库信息接口
// info TODO: 从 @/shared/data/types/knowledge 导入真实的 KnowledgeBase 类型
export interface KnowledgeBaseInfo {
  id: string;
  name: string;
  description?: string;
}

// info Composer Token 属性接口
// info TODO: 从 ../../tokens 导入真实的 ComposerDraftToken 类型
interface ComposerDraftToken {
  id: string;
  kind: string;
  label: string;
  promptText?: string;
  payload?: unknown;
}

// info 知识库 ID 分隔符
const KNOWLEDGE_BASE_IDS_KEY_SEPARATOR = '\u0000';

// info 知识库 Token ID 生成
const composerKnowledgeBaseTokenId = (base: KnowledgeBaseInfo): string => `knowledge:${base.id}`;

// info 知识库转 Composer Token
const knowledgeBaseToComposerToken = (base: KnowledgeBaseInfo): ComposerDraftToken => ({
  id: composerKnowledgeBaseTokenId(base),
  kind: 'knowledge',
  label: base.name,
  promptText: `The user attached knowledge base "${base.name}" (id: ${base.id}) — use that id with the kb_* tools.`,
  payload: base,
});

// info Hook 参数
interface UseComposerKnowledgeBaseScopeParams {
  // info 助手/Agent 配置的知识库 ID 列表
  configuredKnowledgeBaseIds: readonly string[] | undefined;
  // info 全部知识库列表
  allKnowledgeBases: KnowledgeBaseInfo[];
  // info 知识库是否正在加载
  isKnowledgeBasesLoading: boolean;
  // info 作用域键（唯一标识当前会话/主题）
  scopeKey: string;
  // info 当前选中的知识库列表
  selectedKnowledgeBases: KnowledgeBaseInfo[];
  // info 设置选中的知识库列表
  setSelectedKnowledgeBases: Dispatch<SetStateAction<KnowledgeBaseInfo[]>>;
  // info 是否在作用域变更时重新挂载
  remountsOnScopeChange?: boolean;
}

// info Hook 返回值
interface UseComposerKnowledgeBaseScopeResult {
  selectableKnowledgeBases: KnowledgeBaseInfo[];
  selectedKnowledgeBasesInScope: KnowledgeBaseInfo[];
  resolveKnowledgeBaseMarker: (marker: string) => ComposerDraftToken | null;
  restoreKnowledgeBaseSelection: (baseIds: readonly string[]) => void;
}

// info 管理单个 Composer 作用域的知识库选择
export function useComposerKnowledgeBaseScope({
  configuredKnowledgeBaseIds,
  allKnowledgeBases,
  isKnowledgeBasesLoading,
  scopeKey,
  selectedKnowledgeBases,
  setSelectedKnowledgeBases,
  remountsOnScopeChange,
}: UseComposerKnowledgeBaseScopeParams): UseComposerKnowledgeBaseScopeResult {
  const selectedKnowledgeBasesScopeKeyRef = useRef<string | null>(remountsOnScopeChange ? scopeKey : null);

  // info 配置的知识库 ID 集合
  const configuredKnowledgeBaseIdsKey = (configuredKnowledgeBaseIds ?? []).join(KNOWLEDGE_BASE_IDS_KEY_SEPARATOR);
  const configuredKnowledgeBaseIdSet = useMemo(
    () =>
      new Set(
        configuredKnowledgeBaseIdsKey ? configuredKnowledgeBaseIdsKey.split(KNOWLEDGE_BASE_IDS_KEY_SEPARATOR) : [],
      ),
    [configuredKnowledgeBaseIdsKey],
  );

  // info 可用知识库 ID 集合
  const availableKnowledgeBaseIdsKey = useMemo(
    () => allKnowledgeBases.map((base) => base.id).join(KNOWLEDGE_BASE_IDS_KEY_SEPARATOR),
    [allKnowledgeBases],
  );
  const availableKnowledgeBaseIdSet = useMemo(
    () =>
      new Set(availableKnowledgeBaseIdsKey ? availableKnowledgeBaseIdsKey.split(KNOWLEDGE_BASE_IDS_KEY_SEPARATOR) : []),
    [availableKnowledgeBaseIdsKey],
  );

  // info 过滤可选知识库
  const filterSelectableKnowledgeBases = useCallback(
    (bases: readonly KnowledgeBaseInfo[]) => {
      if (configuredKnowledgeBaseIdSet.size === 0)
        return bases.filter((base) => isKnowledgeBasesLoading || availableKnowledgeBaseIdSet.has(base.id));
      return bases.filter(
        (base) =>
          configuredKnowledgeBaseIdSet.has(base.id) &&
          (isKnowledgeBasesLoading || availableKnowledgeBaseIdSet.has(base.id)),
      );
    },
    [availableKnowledgeBaseIdSet, configuredKnowledgeBaseIdSet, isKnowledgeBasesLoading],
  );

  // info 可选知识库列表
  const selectableKnowledgeBases = useMemo(
    () => filterSelectableKnowledgeBases(allKnowledgeBases),
    [allKnowledgeBases, filterSelectableKnowledgeBases],
  );

  // info 知识库标记映射（ID → 知识库）
  const knowledgeBaseMarkerMap = useMemo(() => {
    const map = new Map<string, KnowledgeBaseInfo>();
    selectableKnowledgeBases.forEach((base) => {
      map.set(base.id, base);
      map.set(base.name, base);
      map.set(composerKnowledgeBaseTokenId(base), base);
    });
    return map;
  }, [selectableKnowledgeBases]);

  // info 解析知识库标记为 ComposerToken
  const resolveKnowledgeBaseMarker = useCallback(
    (marker: string): ComposerDraftToken | null => {
      const base = knowledgeBaseMarkerMap.get(marker);
      return base ? knowledgeBaseToComposerToken(base) : null;
    },
    [knowledgeBaseMarkerMap],
  );

  // info 当前作用域下的选中知识库
  const isSelectedKnowledgeBasesScopeCurrent = selectedKnowledgeBasesScopeKeyRef.current === scopeKey;
  const selectedKnowledgeBasesInScope = useMemo(
    () => (isSelectedKnowledgeBasesScopeCurrent ? filterSelectableKnowledgeBases(selectedKnowledgeBases) : []),
    [filterSelectableKnowledgeBases, isSelectedKnowledgeBasesScopeCurrent, selectedKnowledgeBases],
  );

  // info 恢复知识库选择（按 ID 列表）
  const restoreKnowledgeBaseSelection = useCallback(
    (baseIds: readonly string[]) => {
      const wanted = new Set(baseIds);
      setSelectedKnowledgeBases(selectableKnowledgeBases.filter((base) => wanted.has(base.id)));
    },
    [selectableKnowledgeBases, setSelectedKnowledgeBases],
  );

  // info 作用域变更时修剪选中知识库
  useEffect(() => {
    const scopeChanged = selectedKnowledgeBasesScopeKeyRef.current !== scopeKey;
    selectedKnowledgeBasesScopeKeyRef.current = scopeKey;
    setSelectedKnowledgeBases((prev) => {
      const next = scopeChanged ? [] : filterSelectableKnowledgeBases(prev);
      if (next.length === prev.length && next.every((base, index) => base.id === prev[index]?.id)) return prev;
      return next;
    });
  }, [filterSelectableKnowledgeBases, scopeKey, setSelectedKnowledgeBases]);

  return {
    selectableKnowledgeBases,
    selectedKnowledgeBasesInScope,
    resolveKnowledgeBaseMarker,
    restoreKnowledgeBaseSelection,
  };
}