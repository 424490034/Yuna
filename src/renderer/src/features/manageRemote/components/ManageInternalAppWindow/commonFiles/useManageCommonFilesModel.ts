import { message } from 'antd';
import { useCallback, useMemo, useRef, useState } from 'react';
import type {
  CommonFileItem,
  CommonFilesRootType,
} from '../../../apis/commonFiles';
import {
  useCommonFilesDelete,
  useCommonFilesList,
  useCommonFilesOpen,
  useCommonFilesRootPath,
} from '../../../apis/commonFiles';
import { CommonFilesRootOptions } from './consts';
import { CommonFilesListCacheMaxAge } from './consts';
import { buildCommonFilesBreadcrumbs } from './utils/path';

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
export const useManageCommonFilesModel = (rootType: CommonFilesRootType) => {
  // info 当前根路径
  const [rootPath, setRootPath] = useState('');
  // info 当前所在目录
  const [currentPath, setCurrentPath] = useState('');
  // info 当前目录文件列表
  const [items, setItems] = useState<CommonFileItem[]>([]);
  // info 图片预览项
  const [previewItem, setPreviewItem] = useState<CommonFileItem | null>(null);

  const [{ loading: rootLoading }, fetchRootPath] = useCommonFilesRootPath();
  const [{ loading: listLoading }, fetchList] = useCommonFilesList();
  const [, openFile] = useCommonFilesOpen();
  const [, deleteFile] = useCommonFilesDelete();

  // info 接口函数引用稳定化，避免闭包与依赖抖动
  const fetchRootPathRef = useRef(fetchRootPath);
  const fetchListRef = useRef(fetchList);
  const openFileRef = useRef(openFile);
  const deleteFileRef = useRef(deleteFile);

  // info 列表双层缓存：按路径缓存结果，60s 内复用
  const listCacheRef = useRef<Map<string, CommonFilesCacheEntry>>(new Map());
  // info 根路径缓存：避免重复请求同一根目录
  const rootPathCacheRef = useRef<Map<CommonFilesRootType, string>>(new Map());
  // info 根目录请求竞态保护版本号
  const rootRequestIdRef = useRef(0);

  fetchRootPathRef.current = fetchRootPath;
  fetchListRef.current = fetchList;
  openFileRef.current = openFile;
  deleteFileRef.current = deleteFile;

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

      // info 并发保护：丢弃过期请求结果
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

  // info 切换目录到指定路径
  const openPath = useCallback(
    async (path: string) => {
      await loadList(path);
    },
    [loadList],
  );

  // info 强制刷新当前目录列表（跳过缓存）
  const refreshList = useCallback(async () => {
    if (!currentPath) return;
    await loadList(currentPath, { forceRefresh: true });
  }, [currentPath, loadList]);

  // info 页面加载状态
  const loading = useMemo(
    () => rootLoading || listLoading,
    [listLoading, rootLoading],
  );

  return {
    breadcrumbs,
    currentPath,
    enterFolder,
    initRoot,
    items,
    loading,
    openCommonFile,
    openPath,
    previewItem,
    refreshList,
    removeCommonFile,
    rootOption,
    setPreviewItem,
  };
};
