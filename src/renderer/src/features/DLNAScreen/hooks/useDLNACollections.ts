import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import {
  useVideoCollectionQuery,
  VideoCollectionTypeResponse,
} from '../../../apis/videoCollection';

const DEFAULT_COLLECTION_PAGE = 1;
const DEFAULT_COLLECTION_PAGE_SIZE = 100;

/** 视频集管理子hook返回类型 */
export type DLNACollectionsContext = {
  /** 视频集列表 */
  collections: VideoCollectionTypeResponse[];
  /** 选中视频集ID */
  selectedCollectionId?: number;
  /** 选中视频集信息 */
  selectedCollection?: VideoCollectionTypeResponse;
  /** 选中视频集的视频列表 */
  selectedCollectionVideos: VideoCollectionTypeResponse['videos'];
  /** 视频集加载中 */
  collectionsLoading: boolean;
  /* 选择视频集 */
  selectCollection: (collectionId?: number) => void;
  /* 刷新视频集列表 */
  refreshCollections: () => Promise<void>;
};

/** 视频集管理子hook：负责视频集加载与选择 */
export const useDLNACollections = (): DLNACollectionsContext => {
  /* API hook */
  const [collectionState, queryCollections] = useVideoCollectionQuery();

  /* 请求函数引用，避免 useEffect 闭包问题 */
  const queryRef = useRef(queryCollections);

  /* 视频集相关状态 */
  const [collections, setCollections] = useState<VideoCollectionTypeResponse[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<number>();

  /* 同步请求函数引用 */
  useEffect(() => {
    queryRef.current = queryCollections;
  }, [queryCollections]);

  /* 当前选中视频集（派生状态） */
  const selectedCollection = useMemo(
    () => collections.find((item) => item.id === selectedCollectionId),
    [collections, selectedCollectionId],
  );

  /* 选中视频集的视频列表（派生状态） */
  const selectedCollectionVideos = useMemo(
    () => selectedCollection?.videos ?? [],
    [selectedCollection],
  );

  /* 加载视频集列表 */
  const loadCollections = useCallback(
    async (shouldSelectDefault: boolean) => {
      try {
        const response = await queryCollections({
          data: { page: DEFAULT_COLLECTION_PAGE, pageSize: DEFAULT_COLLECTION_PAGE_SIZE },
        });
        const list = response?.data?.list ?? [];
        setCollections(list);
        if (shouldSelectDefault && list.length > 0) {
          setSelectedCollectionId(list[0].id);
        }
      } catch {
        message.error('加载视频集失败');
      }
    },
    [queryCollections],
  );

  /* 选择视频集 */
  const selectCollection = useCallback((collectionId?: number) => {
    setSelectedCollectionId(collectionId);
  }, []);

  /* 刷新视频集列表 */
  const refreshCollections = useCallback(async () => {
    await loadCollections(false);
  }, [loadCollections]);

  /* 初始化：加载视频集并默认选中第一个 */
  useEffect(() => {
    void (async () => {
      try {
        const response = await queryRef.current({
          data: { page: DEFAULT_COLLECTION_PAGE, pageSize: DEFAULT_COLLECTION_PAGE_SIZE },
        });
        const list = response?.data?.list ?? [];
        setCollections(list);
        if (list.length > 0) {
          setSelectedCollectionId(list[0].id);
        }
      } catch {
        message.error('加载视频集失败');
      }
    })();
  }, []);

  return {
    collections,
    selectedCollectionId,
    selectedCollection,
    selectedCollectionVideos,
    collectionsLoading: collectionState.loading,
    selectCollection,
    refreshCollections,
  };
};
