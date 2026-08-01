// info 实体引用 @ 提及源 Hook
// info 构建 @ 提及项列表，用于引用历史会话（Chat: topics, Agent: sessions）
// info 基于 Cherry Studio useEntityReferenceMentionSource.tsx 设计迁移

import { MessageOutlined, AimOutlined } from '@ant-design/icons';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

// info Composer 建议项接口
// info TODO: 从 ../../quickPanel 导入真实的 ComposerSuggestionItem 类型
export interface ComposerSuggestionItem {
  id: string;
  label: string;
  description?: string;
  icon: React.ReactNode;
  filterText?: string;
  disabled?: boolean;
  command: (args: { editor: unknown }) => void;
}

// info 实体引用命中结果
interface EntityReferenceHit {
  id: string;
  title: string;
  subtitle?: string;
  agentId: string | null;
}

// info 引用结果限制（预留，后续接入真实 API 时使用）
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const REFERENCE_RESULT_LIMIT = 50;
// info 引用列表获取限制（预留，后续接入真实 API 时使用）
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const REFERENCE_LIST_FETCH_LIMIT = 200;
// info 引用最小剩余字符数（预留，后续接入真实 API 时使用）
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const REFERENCE_MIN_ROOM_CHARS = 1000;

// info 引用 Token ID 生成
const referenceTokenId = (entityType: 'topic' | 'session', id: string): string => `reference:${entityType}:${id}`;

// info 获取引用命中结果
// info TODO: 接入真实的数据 API（dataApiService.get('/topics') / dataApiService.get('/agent-sessions')）
async function fetchReferenceHits(_entityType: 'topic' | 'session', _q: string): Promise<EntityReferenceHit[]> {
  // info TODO: 接入真实的数据 API
  return [];
}

// info 在编辑器中填充引用 Token 的提示文本（预留，后续接入真实编辑器 API 时使用）
// info TODO: 接入真实的编辑器 API（tiptap Editor）
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function settlePendingReferenceToken(
  _editor: unknown,
  _tokenId: string,
  _promptText: string | null,
): void {
  // info TODO: 实现真实的 Token 填充逻辑
}

// info 实体引用提及选项
export interface EntityReferenceMentionOptions {
  entityType: 'topic' | 'session';
  excludeId?: string;
}

// info 实体引用提及项
export interface EntityReferenceMentionItems {
  getItems: (options: { query: string; editor: unknown }) => Promise<ComposerSuggestionItem[]>;
  hasPendingReference: boolean;
}

// info 构建 @ 提及项列表
// info 空查询列出最近更新的实体，非空查询按名称搜索
export function useEntityReferenceMentionItems({
  entityType,
  excludeId,
}: EntityReferenceMentionOptions): EntityReferenceMentionItems {
  const { t } = useTranslation();
  const stateRef = useRef({ entityType, excludeId, t });
  stateRef.current = { entityType, excludeId, t };
  const [pendingCount, setPendingCount] = useState(0);

  const getItems = useCallback(
    async ({ query, editor: _editor }: { query: string; editor: unknown }): Promise<ComposerSuggestionItem[]> => {
      const { entityType, excludeId, t } = stateRef.current;
      const icon =
        entityType === 'topic'
          ? React.createElement(MessageOutlined)
          : React.createElement(AimOutlined);
      const untitledLabel = entityType === 'topic' ? t('chat.conversation.new') : t('agent.session.new');

      const hits = await fetchReferenceHits(entityType, query.trim());

      const items = hits
        .filter((hit) => hit.id !== excludeId)
        .map((hit): ComposerSuggestionItem => {
          const tokenId = referenceTokenId(entityType, hit.id);
          const title = hit.title.trim() || untitledLabel;
          return {
            id: tokenId,
            label: title,
            description: hit.subtitle,
            icon,
            filterText: `${title} ${hit.subtitle ?? ''}`,
            disabled: false,
            command: ({ editor: _ed }) => {
              // info TODO: 实现真实的 Token 插入逻辑
              setPendingCount((count) => count + 1);
              void (async () => {
                try {
                  // info TODO: 获取引用实体的提示文本并填充
                  setPendingCount((count) => count - 1);
                } catch {
                  setPendingCount((count) => count - 1);
                }
              })();
            },
          };
        });

      return items;
    },
    [],
  );

  return { getItems, hasPendingReference: pendingCount > 0 };
}

// info 实体引用提及源
export interface EntityReferenceMentionSource {
  sources: ComposerSuggestionSource[];
  hasPendingReference: boolean;
}

// info Composer 建议源
// info TODO: 从 ../../quickPanel 导入真实的 ComposerSuggestionSource 类型
export interface ComposerSuggestionSource {
  pluginKey: string;
  char: string;
  title: string;
  allowedPrefixes: string[];
  items: (args: { query: string; editor: unknown }) => Promise<ComposerSuggestionItem[]>;
}

// info Chat Composer 的独立 @ 建议源（Topic 引用）
export function useEntityReferenceMentionSource(options: EntityReferenceMentionOptions): EntityReferenceMentionSource {
  const { entityType } = options;
  const { t } = useTranslation();
  const { getItems, hasPendingReference } = useEntityReferenceMentionItems(options);

  // info 带空状态行的建议源
  const getItemsWithEmptyState = useCallback(
    async (args: { query: string; editor: unknown }): Promise<ComposerSuggestionItem[]> => {
      const items = await getItems(args);
      if (items.length > 0) return items;
      return [
        {
          id: 'entity-reference:no-results',
          label: t(`chat.input.reference_panel.${entityType}.no_results.label`),
          description: t(`chat.input.reference_panel.${entityType}.no_results.description`),
          icon:
            entityType === 'topic'
              ? React.createElement(MessageOutlined)
              : React.createElement(AimOutlined),
          disabled: true,
          command: () => undefined,
        },
      ];
    },
    [entityType, getItems, t],
  );

  const sources = useMemo(
    () => [
      {
        pluginKey: 'entity-reference-mention-suggestion',
        char: '@',
        title: t(`chat.input.reference_panel.${entityType}.title`),
        allowedPrefixes: [' ', '\n'],
        items: getItemsWithEmptyState,
      },
    ],
    [entityType, getItemsWithEmptyState, t],
  );

  return { sources, hasPendingReference };
}