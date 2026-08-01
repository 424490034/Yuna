// info Agent 资源 @ 提及源 Hook
// info 提供 Agent 工作区文件 @ 提及的建议源，支持文件搜索和 Token 插入

import React, { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Folder } from 'lucide-react';
import type { Editor } from '@tiptap/core';

import { serializeComposerDocument } from '../../draft/serialize';
import { agentComposerTokenId, agentFileToComposerToken } from '../agentComposerTokens';
import { getAccessiblePathRelativePath } from './accessiblePath';

// info 本地文件类型常量
const FILE_TYPE = {
  OTHER: 'other',
} as const;

// info 本地 Composer 附件类型
interface ComposerAttachment {
  id: string;
  fileTokenSourceId: string;
  name: string;
  origin_name: string;
  path: string;
  size: number;
  ext: string;
  type: string;
}

// info 本地 Composer 建议项类型
interface ComposerSuggestionItem {
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  filterText?: string;
  disabled?: boolean;
  command: (params: { editor: Editor }) => void;
}

// info 本地 Composer 建议源类型
interface ComposerSuggestionSource {
  pluginKey: string;
  char: string;
  title: string;
  allowedPrefixes: string[];
  items: (params: { query: string; editor: Editor }) => Promise<ComposerSuggestionItem[]>;
}

// info 获取文件基本名称
const getBaseName = (filePath: string): string => {
  const normalized = filePath.replace(/\\/g, '/');
  return normalized.split('/').pop() || normalized;
};

// info 获取文件扩展名
const getFileExtension = (fileName: string): string => {
  const lastDotIndex = fileName.lastIndexOf('.');
  return lastDotIndex > 0 ? fileName.slice(lastDotIndex) : '';
};

// info 生成文件 Token 源 ID
let fileTokenSourceCounter = 0;
const createComposerFileTokenSourceId = (): string => {
  fileTokenSourceCounter += 1;
  return `agent-file-${fileTokenSourceCounter}-${Date.now()}`;
};

// info 从路径创建附件对象
const createAttachmentFromPath = (filePath: string): ComposerAttachment => {
  const name = getBaseName(filePath);
  const ext = getFileExtension(name);
  return {
    id: createComposerFileTokenSourceId(),
    fileTokenSourceId: createComposerFileTokenSourceId(),
    name,
    origin_name: name,
    path: filePath,
    size: 0,
    ext,
    type: FILE_TYPE.OTHER,
  };
};

// info 生成稳定的路径哈希
const createStablePathHash = (value: string): string => {
  let hash = 0;
  for (let index = 0; index < value.length; index++) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
};

// info 生成 Agent 资源项 ID
const createAgentResourceItemId = (filePath: string): string =>
  `agent-resource:${createStablePathHash(filePath.replace(/\\/g, '/'))}`;

// info 空查询时文件列表上限
const EMPTY_QUERY_FILE_LIMIT = 5;

// info 创建分组标题项
const createGroupHeaderItem = (id: string, label: string): ComposerSuggestionItem => ({
  id,
  label,
  disabled: true,
  command: () => undefined,
});

// info Agent 资源提及选项
interface AgentResourceMentionOptions {
  // info 可访问路径列表
  accessiblePaths: readonly string[];
  // info 当前附件列表
  files: ComposerAttachment[];
  // info 设置附件列表
  setFiles: React.Dispatch<React.SetStateAction<ComposerAttachment[]>>;
  // info 是否启用
  enabled: boolean;
  // info 额外项获取函数
  getAdditionalItems?: (options: { query: string; editor: Editor }) => Promise<ComposerSuggestionItem[]>;
}

// info 提供 Agent 编辑器的 @ 提及建议源
export function useAgentResourceMentionSource({
  accessiblePaths,
  files,
  setFiles,
  enabled,
  getAdditionalItems,
}: AgentResourceMentionOptions): ComposerSuggestionSource[] {
  const { t } = useTranslation();
  const resourceMentionStateRef = useRef({
    accessiblePaths,
    files,
    setFiles,
    getAdditionalItems,
    t,
  });
  resourceMentionStateRef.current = { accessiblePaths, files, setFiles, getAdditionalItems, t };

  // info 资源提及建议源
  const resourceMentionSource = useMemo<ComposerSuggestionSource>(
    () => ({
      pluginKey: 'agent-resource-mention-suggestion',
      char: '@',
      title: t('chat.input.resource_panel.title'),
      allowedPrefixes: [' ', '\n'],
      items: async ({ query, editor }) => {
        const { accessiblePaths: currentPaths, files: currentFiles, setFiles: setCurrentFiles, getAdditionalItems: currentGetAdditional, t: currentT } = resourceMentionStateRef.current;

        // info 预加载额外项，避免后续 await 失败导致整个源被替换
        const additionalItemsPromise = currentGetAdditional
          ?.({ query, editor })
          .catch((): ComposerSuggestionItem[] => [
            {
              id: 'agent-resource:sessions-error',
              label: currentT('common.error'),
              description: currentT('chat.input.reference_panel.load_failed'),
              disabled: true,
              command: () => undefined,
            },
          ]);

        const fileItems: ComposerSuggestionItem[] = [];

        if (currentPaths.length > 0) {
          // info 构建文件列表（本地过滤，无远程 API 调用）
          const searchPattern = query.trim().toLowerCase() || '.';
          const matchedFiles: string[] = [];

          // info 从附件列表中匹配文件
          for (const currentFile of currentFiles) {
            const relativePath = getAccessiblePathRelativePath(currentFile.path, currentPaths);
            const lowerPath = relativePath.toLowerCase();
            if (searchPattern === '.' || lowerPath.includes(searchPattern)) {
              matchedFiles.push(currentFile.path);
            }
          }

          if (matchedFiles.length === 0 && currentFiles.length > 0) {
            // info 无匹配文件时显示提示
            fileItems.push({
              id: 'agent-resource:no-match',
              label: currentT('common.error'),
              description: currentT('chat.input.resource_panel.no_file_found.description'),
              icon: <Folder size={16} />,
              disabled: true,
              command: () => undefined,
            });
          } else {
            // info 构建文件建议项
            for (const filePath of matchedFiles.slice(0, 50)) {
              const relativePath = getAccessiblePathRelativePath(filePath, currentPaths);
              const file = currentFiles.find((f) => f.path === filePath);
              const tokenFile = file ?? createAttachmentFromPath(filePath);
              const token = agentFileToComposerToken(tokenFile);
              const isSelectedFile = (currentFile: ComposerAttachment) =>
                currentFile.path === filePath || agentComposerTokenId.file(currentFile) === token.id;

              fileItems.push({
                id: createAgentResourceItemId(filePath),
                label: relativePath,
                description: filePath,
                icon: <Folder size={16} />,
                filterText: `${relativePath} ${filePath}`,
                disabled: currentFiles.some(isSelectedFile),
                command: ({ editor: cmdEditor }) => {
                  const exists = serializeComposerDocument(cmdEditor).tokens.some(
                    (currentToken) => currentToken.id === token.id,
                  );
                  if (!exists) {
                    cmdEditor.chain().focus().insertComposerToken(token).insertContent(' ').run();
                  }
                  setCurrentFiles((prevFiles) =>
                    prevFiles.some(isSelectedFile) ? prevFiles : [...prevFiles, tokenFile],
                  );
                },
              });
            }
          }
        }

        const additionalItems = additionalItemsPromise ? await additionalItemsPromise : [];
        if (fileItems.length === 0 && additionalItems.length === 0 && currentPaths.length === 0) {
          return [
            {
              id: 'agent-resource:no-paths',
              label: currentT('chat.input.resource_panel.no_file_found.label'),
              description: currentT('chat.input.resource_panel.no_file_found.description'),
              icon: <Folder size={16} />,
              disabled: true,
              command: () => undefined,
            },
          ];
        }

        // info 空查询时分组显示
        if (!query.trim() && additionalItems.length > 0) {
          const grouped: ComposerSuggestionItem[] = [];
          if (fileItems.length > 0) {
            grouped.push(
              createGroupHeaderItem(
                'agent-resource:files-header',
                currentT('chat.input.resource_panel.categories.files'),
              ),
              ...fileItems.slice(0, EMPTY_QUERY_FILE_LIMIT),
            );
          }
          grouped.push(
            createGroupHeaderItem(
              'agent-resource:sessions-header',
              currentT('chat.input.reference_panel.session.title'),
            ),
            ...additionalItems,
          );
          return grouped;
        }

        return [...fileItems, ...additionalItems];
      },
    }),
    [t],
  );

  // info 构建建议源列表
  return useMemo(
    () => (enabled || getAdditionalItems ? [resourceMentionSource] : []),
    [enabled, getAdditionalItems, resourceMentionSource],
  );
}