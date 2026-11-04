import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EdgeBookmarkImportNode,
  useEdgeBookmarksDelete,
  useEdgeBookmarksFolderCreate,
  useEdgeBookmarksFolderUpdate,
  useEdgeBookmarksImport,
  useEdgeBookmarksQuery,
  useEdgeBookmarksReorder,
  useEdgeBookmarksSave,
} from '../../../apis/edge/bookmarks';
import {
  BookmarkFolderNode,
  BookmarkFolderOption,
  BookmarkImportResult,
  BookmarkLinkNode,
  BookmarkNode,
  BookmarkStore,
  ImportedBookmarkNode,
} from '../types';
import { parseChromeBookmarkHtml } from '../utils/bookmarkHtmlParser';
import { serializeBookmarkStoreToChromeHtml } from '../utils/bookmarkHtmlSerializer';
import { useFaviconSync } from '../utils/faviconSync';

const BOOKMARK_STORAGE_KEY = 'yuna:edge:bookmarks:v1';
const BOOKMARK_MIGRATION_KEY = 'yuna:edge:bookmarks:migrated:v1';
// info 旧版本 key（历史存储/迁移标记数据兼容读取）
const LEGACY_BOOKMARK_STORAGE_KEY = 'yuan:edge:bookmarks:v1';
const LEGACY_BOOKMARK_MIGRATION_KEY = 'yuan:edge:bookmarks:migrated:v1';
const BOOKMARK_STORE_VERSION = 1;
const BOOKMARK_BAR_ID = 'edge-bookmarks-bar';
const OTHER_BOOKMARKS_ID = 'edge-other-bookmarks';

interface SaveBookmarkParams {
  title: string;
  url: string;
  parentId: string;
  icon?: string;
  id?: string;
}

interface UpdateBookmarkParams extends SaveBookmarkParams {
  id: string;
}

interface CreateFolderParams {
  title: string;
  parentId: string;
}

interface ImportBookmarksParams {
  htmlText: string;
  targetParentId?: string;
  batchTitle?: string;
}

interface UseBookmarksReturn {
  store: BookmarkStore;
  bookmarkBarItems: BookmarkNode[];
  bookmarkItems: BookmarkLinkNode[];
  folderOptions: BookmarkFolderOption[];
  loading: boolean;
  refreshBookmarks: () => Promise<BookmarkStore>;
  findBookmarkByUrl: (url: string) => BookmarkLinkNode | null;
  saveBookmark: (params: SaveBookmarkParams) => Promise<void>;
  updateBookmark: (params: UpdateBookmarkParams) => Promise<void>;
  deleteNode: (nodeId: string) => Promise<void>;
  createFolder: (params: CreateFolderParams) => Promise<BookmarkFolderNode>;
  updateFolderTitle: (folderId: string, title: string) => Promise<void>;
  reorderNodes: (parentId: string, orderedIds: string[]) => Promise<void>;
  importBookmarks: (params: ImportBookmarksParams) => Promise<BookmarkImportResult>;
  exportBookmarks: () => Promise<string>;
  getChildren: (parentId: string) => BookmarkNode[];
}

const createEmptyBookmarkStore = (): BookmarkStore => {
  const now = Date.now();

  return {
    version: BOOKMARK_STORE_VERSION,
    bookmarkBarId: BOOKMARK_BAR_ID,
    otherBookmarksId: OTHER_BOOKMARKS_ID,
    nodes: {
      [BOOKMARK_BAR_ID]: {
        id: BOOKMARK_BAR_ID,
        type: 'folder',
        title: '书签栏',
        parentId: null,
        order: 0,
        createdAt: now,
        updatedAt: now,
        childrenIds: [],
      },
      [OTHER_BOOKMARKS_ID]: {
        id: OTHER_BOOKMARKS_ID,
        type: 'folder',
        title: '其他书签',
        parentId: null,
        order: 1,
        createdAt: now,
        updatedAt: now,
        childrenIds: [],
      },
    },
  };
};

const isFolderNode = (node: BookmarkNode | null | undefined): node is BookmarkFolderNode => {
  return node?.type === 'folder';
};

const isBookmarkNode = (node: BookmarkNode | null | undefined): node is BookmarkLinkNode => {
  return node?.type === 'bookmark';
};

const normalizeBookmarkUrl = (url: string): string => {
  try {
    const urlObj = new URL(url);
    urlObj.hash = '';

    return urlObj.toString().replace(/\/$/, '');
  } catch {
    return url.trim().replace(/\/$/, '');
  }
};

const getSortedChildren = (store: BookmarkStore, parentId: string): BookmarkNode[] => {
  const parent = store.nodes[parentId];

  if (!isFolderNode(parent)) {
    return [];
  }

  return parent.childrenIds
    .map((id) => store.nodes[id])
    .filter((node): node is BookmarkNode => Boolean(node))
    .sort((prev, next) => prev.order - next.order);
};

const isBookmarkStore = (value: unknown): value is BookmarkStore => {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const store = value as Partial<BookmarkStore>;

  return (
    store.version === BOOKMARK_STORE_VERSION &&
    typeof store.bookmarkBarId === 'string' &&
    typeof store.otherBookmarksId === 'string' &&
    !!store.nodes &&
    typeof store.nodes === 'object'
  );
};

const readLegacyBookmarkStore = (): BookmarkStore | null => {
  try {
    // 兼容旧版本 key：新 key 无数据时回退读取旧 key
    const raw =
      window.localStorage.getItem(BOOKMARK_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_BOOKMARK_STORAGE_KEY);

    if (!raw) {
      return null;
    }

    const parsed: unknown = JSON.parse(raw);

    return isBookmarkStore(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const hasUserBookmarks = (store: BookmarkStore): boolean => {
  return Object.values(store.nodes).some(
    (node) => node.type === 'bookmark' && !node.id.startsWith('default-bookmark-'),
  );
};

const mapImportedNodeToRequest = (node: ImportedBookmarkNode): EdgeBookmarkImportNode => {
  if (node.type === 'bookmark') {
    return {
      id: node.id,
      type: 'bookmark',
      title: node.title,
      url: node.url,
      icon: node.icon,
      addDate: node.addDate,
      lastModified: node.lastModified,
    };
  }

  return {
    id: node.id,
    type: 'folder',
    title: node.title,
    addDate: node.addDate,
    lastModified: node.lastModified,
    children: node.children.map(mapImportedNodeToRequest),
  };
};

const mapLegacyNodeToImportNode = (
  store: BookmarkStore,
  node: BookmarkNode,
): ImportedBookmarkNode | null => {
  if (node.id.startsWith('default-bookmark-')) {
    return null;
  }

  if (isBookmarkNode(node)) {
    return {
      id: node.id,
      type: 'bookmark',
      title: node.title,
      url: node.url,
      icon: node.icon,
      addDate: node.createdAt,
      lastModified: node.updatedAt,
    };
  }

  if (!isFolderNode(node)) {
    return null;
  }

  return {
    id: node.id,
    type: 'folder',
    title: node.title,
    addDate: node.createdAt,
    lastModified: node.updatedAt,
    children: node.childrenIds
      .map((childId) => store.nodes[childId])
      .map((child) => mapLegacyNodeToImportNode(store, child))
      .filter((child): child is ImportedBookmarkNode => Boolean(child)),
  };
};

const createImportBatchTitle = (prefix: string): string => {
  const now = new Date();
  const pad = (value: number) => value.toString().padStart(2, '0');

  return `${prefix} - ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate(),
  )} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
};

export const useBookmarks = (): UseBookmarksReturn => {
  const [queryResult, queryBookmarks] = useEdgeBookmarksQuery();
  const [saveResult, saveBookmarkRequest] = useEdgeBookmarksSave();
  const [createFolderResult, createFolderRequest] = useEdgeBookmarksFolderCreate();
  const [updateFolderResult, updateFolderRequest] = useEdgeBookmarksFolderUpdate();
  const [deleteResult, deleteRequest] = useEdgeBookmarksDelete();
  const [reorderResult, reorderRequest] = useEdgeBookmarksReorder();
  const [importResult, importRequest] = useEdgeBookmarksImport();
  const [store, setStore] = useState<BookmarkStore>(createEmptyBookmarkStore);
  const initializedRef = useRef(false);
  const queryBookmarksRef = useRef(queryBookmarks);
  const importRequestRef = useRef(importRequest);
  const migrateLegacyBookmarksRef = useRef<(nextStore: BookmarkStore) => Promise<void>>(async () => undefined);

  // info Favicon 缓存联动(导入后批量抓取 / 导出前查询缓存)
  const { triggerImportFaviconSync, enrichStoreWithFavicon } = useFaviconSync();

  queryBookmarksRef.current = queryBookmarks;
  importRequestRef.current = importRequest;

  const loading = Boolean(
    queryResult.loading ||
      saveResult.loading ||
      createFolderResult.loading ||
      updateFolderResult.loading ||
      deleteResult.loading ||
      reorderResult.loading ||
      importResult.loading,
  );

  const refreshBookmarks = useCallback(async () => {
    const response = await queryBookmarks();
    // info 接口失败/形状异常时保守空库兜底，防 undefined 链式崩溃
    const nextStore = response.data?.data ?? createEmptyBookmarkStore();
    setStore(nextStore);

    return nextStore;
  }, [queryBookmarks]);

  const migrateLegacyBookmarks = useCallback(
    async (nextStore: BookmarkStore) => {
      // 兼容旧版本迁移标记：新 key 与旧 key 任一已迁移即跳过
      if (
        window.localStorage.getItem(BOOKMARK_MIGRATION_KEY) === '1' ||
        window.localStorage.getItem(LEGACY_BOOKMARK_MIGRATION_KEY) === '1'
      ) {
        return;
      }

      const legacyStore = readLegacyBookmarkStore();

      if (!legacyStore || !hasUserBookmarks(legacyStore) || hasUserBookmarks(nextStore)) {
        window.localStorage.setItem(BOOKMARK_MIGRATION_KEY, '1');
        return;
      }

      const rootIds = [legacyStore.bookmarkBarId, legacyStore.otherBookmarksId];
      const legacyNodes = rootIds.flatMap((rootId) => {
        const root = legacyStore.nodes[rootId];

        return isFolderNode(root)
          ? root.childrenIds
              .map((childId) => legacyStore.nodes[childId])
              .map((node) => mapLegacyNodeToImportNode(legacyStore, node))
              .filter((node): node is ImportedBookmarkNode => Boolean(node))
          : [];
      });

      if (legacyNodes.length === 0) {
        window.localStorage.setItem(BOOKMARK_MIGRATION_KEY, '1');
        return;
      }

      const response = await importRequestRef.current({
        data: {
          targetParentId: nextStore.bookmarkBarId,
          batchTitle: createImportBatchTitle('迁移自旧版书签'),
          nodes: legacyNodes.map(mapImportedNodeToRequest),
        },
      });
      setStore(response.data.data.store);
      window.localStorage.setItem(BOOKMARK_MIGRATION_KEY, '1');
    },
    [],
  );

  migrateLegacyBookmarksRef.current = migrateLegacyBookmarks;

  useEffect(() => {
    if (initializedRef.current) {
      return;
    }

    initializedRef.current = true;
    void queryBookmarksRef.current().then((response) => {
      // info 接口失败/形状异常时保守空库兜底，防 undefined 链式崩溃
      const nextStore = response.data?.data ?? createEmptyBookmarkStore();
      setStore(nextStore);
      void migrateLegacyBookmarksRef.current(nextStore);
    });
  }, []);

  const getChildren = useCallback(
    (parentId: string) => {
      return getSortedChildren(store, parentId);
    },
    [store],
  );

  const bookmarkBarItems = useMemo(() => {
    return getSortedChildren(store, store.bookmarkBarId);
  }, [store]);

  const bookmarkItems = useMemo(() => {
    return Object.values(store.nodes)
      .filter(isBookmarkNode)
      .sort((prev, next) => prev.order - next.order);
  }, [store]);

  const folderOptions = useMemo(() => {
    return Object.values(store.nodes)
      .filter(isFolderNode)
      .filter((folder) => folder.id !== store.otherBookmarksId)
      .map((folder) => ({
        label: folder.title,
        value: folder.id,
      }));
  }, [store]);

  const findBookmarkByUrl = useCallback(
    (url: string) => {
      const normalizedUrl = normalizeBookmarkUrl(url);

      return (
        bookmarkItems.find((bookmark) => normalizeBookmarkUrl(bookmark.url) === normalizedUrl) ||
        null
      );
    },
    [bookmarkItems],
  );

  const saveBookmark = useCallback(
    async (params: SaveBookmarkParams) => {
      const response = await saveBookmarkRequest({ data: params });
      setStore(response.data.data);
    },
    [saveBookmarkRequest],
  );

  const updateBookmark = useCallback(
    async (params: UpdateBookmarkParams) => {
      await saveBookmark(params);
    },
    [saveBookmark],
  );

  const deleteNode = useCallback(
    async (nodeId: string) => {
      const response = await deleteRequest({ data: { nodeId } });
      setStore(response.data.data);
    },
    [deleteRequest],
  );

  const createFolder = useCallback(
    async (params: CreateFolderParams) => {
      const response = await createFolderRequest({ data: params });
      setStore(response.data.data);
      const createdFolder = Object.values(response.data.data.nodes)
        .filter(isFolderNode)
        .sort((prev, next) => next.createdAt - prev.createdAt)[0];

      return createdFolder;
    },
    [createFolderRequest],
  );

  const updateFolderTitle = useCallback(
    async (folderId: string, title: string) => {
      const response = await updateFolderRequest({ data: { folderId, title } });
      setStore(response.data.data);
    },
    [updateFolderRequest],
  );

  const reorderNodes = useCallback(
    async (parentId: string, orderedIds: string[]) => {
      const response = await reorderRequest({ data: { parentId, orderedIds } });
      setStore(response.data.data);
    },
    [reorderRequest],
  );

  const importBookmarks = useCallback(
    async (params: ImportBookmarksParams) => {
      const parsedNodes = parseChromeBookmarkHtml(params.htmlText);
      const nodes = parsedNodes.map(mapImportedNodeToRequest);
      const response = await importRequest({
        data: {
          targetParentId: params.targetParentId || store.bookmarkBarId,
          batchTitle: params.batchTitle || createImportBatchTitle('导入自 Chrome'),
          nodes,
        },
      });
      setStore(response.data.data.store);

      // info 异步触发 favicon 批量抓取(不等待,不影响导入返回)
      triggerImportFaviconSync(parsedNodes);

      return response.data.data.result;
    },
    [importRequest, store.bookmarkBarId, triggerImportFaviconSync],
  );

  const exportBookmarks = useCallback(async () => {
    const latestStore = await refreshBookmarks();
    // info 导出前把缓存命中的 favicon 写入 store(已命中 data URL 优先于原始 icon)
    const enrichedStore = await enrichStoreWithFavicon(latestStore);

    return serializeBookmarkStoreToChromeHtml(enrichedStore);
  }, [enrichStoreWithFavicon, refreshBookmarks]);

  return {
    store,
    bookmarkBarItems,
    bookmarkItems,
    folderOptions,
    loading,
    refreshBookmarks,
    findBookmarkByUrl,
    saveBookmark,
    updateBookmark,
    deleteNode,
    createFolder,
    updateFolderTitle,
    reorderNodes,
    importBookmarks,
    exportBookmarks,
    getChildren,
  };
};
