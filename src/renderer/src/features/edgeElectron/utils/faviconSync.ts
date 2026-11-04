import { useCallback, useRef } from 'react';
import {
  useEdgeFaviconBatchRefresh,
  useEdgeFaviconQueryBatch,
} from '../../../apis/edge/faviconCache';
import type {
  BookmarkLinkNode,
  BookmarkStore,
  ImportedBookmarkNode,
} from '../types';
import { normalizePageUrl } from './urlUtils';

// info 从导入节点树中收集所有书签 URL
const collectUrlsFromImportedNodes = (nodes: ImportedBookmarkNode[]): string[] => {
  const urls: string[] = [];

  const walk = (list: ImportedBookmarkNode[]) => {
    list.forEach((node) => {
      if (node.type === 'bookmark') {
        urls.push(node.url);
      } else if (node.children.length > 0) {
        walk(node.children);
      }
    });
  };

  walk(nodes);

  return urls;
};

// info 从 BookmarkStore 中收集所有书签节点的 URL(用于导出前预抓取)
export const collectBookmarkUrls = (store: BookmarkStore): string[] => {
  const urls: string[] = [];

  Object.values(store.nodes).forEach((node) => {
    if (node.type === 'bookmark') {
      urls.push(node.url);
    }
  });

  return urls;
};

// info 使用 Hook 形式的联动工具(供 useBookmarks 调用)
export const useFaviconSync = () => {
  const [, queryBatch] = useEdgeFaviconQueryBatch();
  const [, batchRefresh] = useEdgeFaviconBatchRefresh();

  // info 接口实例 ref(避免 useCallback 依赖不稳定)
  const queryBatchRef = useRef(queryBatch);
  queryBatchRef.current = queryBatch;
  const batchRefreshRef = useRef(batchRefresh);
  batchRefreshRef.current = batchRefresh;

  // info 导入后异步触发批量抓取(fire-and-forget,不阻塞导入主流程)
  const triggerImportFaviconSync = useCallback(
    (importedNodes: ImportedBookmarkNode[]): void => {
      const urls = collectUrlsFromImportedNodes(importedNodes);

      if (urls.length === 0) {
        return;
      }

      // info 去重
      const uniqueUrls = Array.from(new Set(urls.map(normalizePageUrl)));

      // info 异步触发,不等待
      void batchRefreshRef.current({ data: { pageUrls: uniqueUrls, force: false } }).catch(() => {
        // info 后台同步失败忽略,不影响导入结果
      });
    },
    [],
  );

  // info 导出前批量查询缓存,把命中的 data URL 写回 store(返回新 store)
  const enrichStoreWithFavicon = useCallback(
    async (store: BookmarkStore): Promise<BookmarkStore> => {
      const urls = collectBookmarkUrls(store);

      if (urls.length === 0) {
        return store;
      }

      try {
        const response = await queryBatchRef.current({ data: { pageUrls: urls } });
        const cacheMap = response.data.data.items;

        // info 构建新 store,只更新命中缓存且无 icon 的书签
        const nextStore: BookmarkStore = {
          ...store,
          nodes: { ...store.nodes },
        };

        Object.values(nextStore.nodes).forEach((node) => {
          if (node.type !== 'bookmark') {
            return;
          }

          // info 已有 icon 保留(可能来自原始导入或手动设置)
          if (node.icon) {
            return;
          }

          const cached = cacheMap[node.url];

          if (cached?.dataUrl) {
            nextStore.nodes[node.id] = {
              ...node,
              icon: cached.dataUrl,
            } as BookmarkLinkNode;
          }
        });

        return nextStore;
      } catch {
        // info 查询失败返回原 store,导出使用原始 icon
        return store;
      }
    },
    [],
  );

  return {
    triggerImportFaviconSync,
    enrichStoreWithFavicon,
  };
};
