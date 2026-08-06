// info 实体引用 @ 提及源 Hook
// info 构建 @ 提及项列表，用于引用历史会话（Chat: topics, Agent: sessions）
// info 参考 useEntityReferenceMentionSource.tsx 设计

import { useCallback, useMemo } from 'react';
import type { Editor } from '@tiptap/core';
import type { QuickPanelItem } from '../../quickPanel/suggestionItem';
import type { ComposerSuggestionSource } from '../../suggestionExtension';
import {
  getEntityReferenceItems,
  hasPendingReference,
  insertEntityReference,
} from '../../quickPanel/entityReferenceSource';

// info 实体引用提及选项
export interface EntityReferenceMentionOptions {
  // info 后端 featureType（edge/terminal/desktop/wallpaper/app），决定会话列表与 transcript 加载的作用域
  featureType?: string;
  excludeId?: string;
}

// info 实体引用提及项
export interface EntityReferenceMentionItems {
  getItems: (options: { query: string; editor: Editor }) => Promise<QuickPanelItem[]>;
  hasPendingReference: boolean;
}

// info 构建 @ 提及项列表
// info 空查询列出最近更新的实体，非空查询按名称搜索
export function useEntityReferenceMentionItems({
  featureType,
  excludeId,
}: EntityReferenceMentionOptions): EntityReferenceMentionItems {
  // info 后端会话列表按 featureType 分发（默认 edge 场景，与 V2ChatContent 持久化端点一致）
  const resolvedFeatureType = featureType ?? 'edge';
  const getItems = useCallback(
    async ({ query, editor: _editor }: { query: string; editor: Editor }): Promise<QuickPanelItem[]> => {
      const items = await getEntityReferenceItems(query, resolvedFeatureType, excludeId);
      return items;
    },
    [excludeId, resolvedFeatureType],
  );

  return { getItems, hasPendingReference: hasPendingReference() };
}

// info 实体引用提及源
export interface EntityReferenceMentionSource {
  sources: ComposerSuggestionSource[];
  hasPendingReference: boolean;
}

// info Chat Composer 的独立 @ 建议源（Topic 引用）
export function useEntityReferenceMentionSource(options: EntityReferenceMentionOptions): EntityReferenceMentionSource {
  const { featureType, excludeId } = options;
  const { hasPendingReference } = useEntityReferenceMentionItems(options);
  // info 后端 featureType（默认 edge，与持久化端点一致）
  const resolvedFeatureType = featureType ?? 'edge';

  const sources = useMemo<ComposerSuggestionSource[]>(
    () => [
      {
        pluginKey: 'entity-reference-mention-suggestion',
        char: '@',
        allowedPrefixes: [' ', '\n'],
        items: async (query: string) =>
          getEntityReferenceItems(query, resolvedFeatureType, excludeId),
        command: (editor, range, props) => {
          if (props.disabled) return;
          const payload = props.payload as { conversationId?: string; title?: string } | undefined;
          const sessionId = payload?.conversationId;
          const title = payload?.title || props.label;
          if (!sessionId || typeof sessionId !== 'string') return;
          editor.chain().focus().deleteRange(range).run();
          insertEntityReference(editor, sessionId, title, resolvedFeatureType);
        },
      },
    ],
    [excludeId, resolvedFeatureType],
  );

  return { sources, hasPendingReference };
}