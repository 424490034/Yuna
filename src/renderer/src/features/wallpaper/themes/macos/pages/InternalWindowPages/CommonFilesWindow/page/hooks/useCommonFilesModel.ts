import { message } from 'antd';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  CommonFileItem,
  CommonFilesRootType,
  useCommonFilesDelete,
  useCommonFilesDrop,
  useCommonFilesList,
  useCommonFilesOpen,
  useCommonFilesPasteClipboard,
  useCommonFilesRootPath,
} from '../../../../../../../../../apis/commonFiles';
import { CommonFilesRootOptions } from '../consts/roots';
import { buildCommonFilesBreadcrumbs } from '../utils/path';

// info 常用文件目录缓存有效时间
const CommonFilesListCacheMaxAge = 60 * 1000;

// info 常用文件目录缓存项
type CommonFilesCacheEntry = {
  currentPath: string;
  items: CommonFileItem[];
  cachedAt: number;
};

// info 常用文件目录加载配置
type CommonFilesLoadListOptions = {
  forceRefresh?: boolean;
};

// info 常用文件页面数据模型
export const useCommonFilesModel = (rootType: CommonFilesRootType) => {
  const [rootPath, setRootPath] = useState('');
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState<CommonFileItem[]>([]);
  const [previewItem, setPreviewItem] = useState<CommonFileItem | null>(null);
  const [{ loading: rootLoading }, fetchRootPath] = useCommonFilesRootPath();
  const [{ loading: listLoading }, fetchList] = useCommonFilesList();
  const [, openFile] = useCommonFilesOpen();
  const [, deleteFile] = useCommonFilesDelete();
  const [, dropFiles] = useCommonFilesDrop();
  const [, pasteClipboard] = useCommonFilesPasteClipboard();
  const fetchRootPathRef = useRef(fetchRootPath);
  const fetchListRef = useRef(fetchList);
  const openFileRef = useRef(openFile);
  const deleteFileRef = useRef(deleteFile);
  const dropFilesRef = useRef(dropFiles);
  const pasteClipboardRef = useRef(pasteClipboard);
  const isPastingRef = useRef(false);
  const listCacheRef = useRef<Map<string, CommonFilesCacheEntry>>(new Map());
  const rootPathCacheRef = useRef<Map<CommonFilesRootType, string>>(new Map());
  const rootRequestIdRef = useRef(0);

  fetchRootPathRef.current = fetchRootPath;
  fetchListRef.current = fetchList;
  openFileRef.current = openFile;
  deleteFileRef.current = deleteFile;
  dropFilesRef.current = dropFiles;
  pasteClipboardRef.current = pasteClipboard;

  // info 当前根目录入口配置
  const rootOption = useMemo(() => {
    return (
      CommonFilesRootOptions.find((item) => item.rootType === rootType) ??
      CommonFilesRootOptions[0]
    );
  }, [rootType]);

  // info 当前面包屑数据
  const breadcrumbs = useMemo(() => {
    if (!rootPath || !currentPath) return [];

    return buildCommonFilesBreadcrumbs({
      rootPath,
      rootLabel: rootOption.label,
      currentPath,
    });
  }, [currentPath, rootOption.label, rootPath]);

  // info 加载指定目录内容
  const loadList = useCallback(
    async (path: string, options?: CommonFilesLoadListOptions) => {
      const cacheEntry = listCacheRef.current.get(path);
      const now = Date.now();

      if (
        !options?.forceRefresh &&
        cacheEntry &&
        now - cacheEntry.cachedAt < CommonFilesListCacheMaxAge
      ) {
        setCurrentPath(cacheEntry.currentPath);
        setItems(cacheEntry.items);
        return;
      }

      const result = await fetchListRef.current({ data: { path } });

      const nextCacheEntry: CommonFilesCacheEntry = {
        currentPath: result.data.currentPath,
        items: result.data.items,
        cachedAt: Date.now(),
      };

      listCacheRef.current.set(path, nextCacheEntry);
      setCurrentPath(nextCacheEntry.currentPath);
      setItems(nextCacheEntry.items);
    },
    [],
  );

  // info 初始化当前根目录
  const initRoot = useCallback(async () => {
    const requestId = rootRequestIdRef.current + 1;
    rootRequestIdRef.current = requestId;

    try {
      const cachedRootPath = rootPathCacheRef.current.get(rootType);
      const nextRootPath =
        cachedRootPath ??
        (await fetchRootPathRef.current({ data: { rootType } })).data.path;

      if (requestId !== rootRequestIdRef.current) return;

      rootPathCacheRef.current.set(rootType, nextRootPath);
      setRootPath(nextRootPath);
      await loadList(nextRootPath);
    } catch {
      if (requestId === rootRequestIdRef.current)
        message.error('加载常用目录失败');
    }
  }, [loadList, rootType]);

  // info 进入文件夹
  const enterFolder = useCallback(
    async (item: CommonFileItem) => {
      await loadList(item.path);
    },
    [loadList],
  );

  // info 打开文件或图片预览
  const openCommonFile = useCallback(
    async (
      item: CommonFileItem,
      openMode: 'system' | 'preview' = 'preview',
    ) => {
      if (item.kind === 'folder') {
        await enterFolder(item);
        return;
      }

      if (item.mediaKind === 'image' && openMode === 'preview') {
        setPreviewItem(item);
        return;
      }

      await openFileRef.current({
        data: {
          path: item.path,
          mediaKind: item.mediaKind,
          openMode: 'system',
        },
      });
    },
    [enterFolder],
  );

  // info 删除文件或文件夹
  const removeCommonFile = useCallback(
    async (item: CommonFileItem) => {
      await deleteFileRef.current({ data: { path: item.path } });
      listCacheRef.current.delete(currentPath);
      message.success('删除成功');
      await loadList(currentPath, { forceRefresh: true });
    },
    [currentPath, loadList],
  );

  // info 拖拽文件落盘
  const dropCommonFiles = useCallback(
    async (sourcePaths: string[]) => {
      if (!sourcePaths.length || !currentPath) return;

      try {
        await dropFilesRef.current({
          data: {
            sourcePaths,
            targetPath: currentPath,
            targetKind: currentPath === rootPath ? 'desktop' : 'folder',
          },
        });
        listCacheRef.current.delete(currentPath);
        message.success('文件已放入当前目录');
        await loadList(currentPath, { forceRefresh: true });
      } catch {
        message.error('文件拖拽失败');
      }
    },
    [currentPath, loadList, rootPath],
  );

  // info 粘贴剪贴板内容到当前目录
  const pasteClipboardToCurrentPath = useCallback(async () => {
    if (!currentPath || isPastingRef.current) return;

    isPastingRef.current = true;

    try {
      const result = await pasteClipboardRef.current({
        data: {
          rootType,
          targetPath: currentPath,
        },
      });

      if (!result.data.pastedCount) {
        message.info('剪贴板中没有可粘贴的文件或图片');
        return;
      }

      listCacheRef.current.delete(currentPath);
      message.success('已粘贴到当前目录');
      await loadList(currentPath, { forceRefresh: true });
    } catch {
      message.error('粘贴失败');
    } finally {
      isPastingRef.current = false;
    }
  }, [currentPath, loadList, rootType]);

  // info 页面加载状态
  const loading = useMemo(
    () => rootLoading || listLoading,
    [listLoading, rootLoading],
  );

  return {
    breadcrumbs,
    currentPath,
    dropCommonFiles,
    enterFolder,
    initRoot,
    items,
    loadList,
    loading,
    openCommonFile,
    pasteClipboardToCurrentPath,
    previewItem,
    removeCommonFile,
    rootOption,
    setPreviewItem,
  };
};
