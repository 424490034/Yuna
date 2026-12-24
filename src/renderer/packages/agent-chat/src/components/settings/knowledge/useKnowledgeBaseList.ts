// info 知识库列表状态与分页/筛选控制
import { useCallback, useEffect, useRef, useState } from 'react';
import { useKnowledgeBaseListPage } from '../../../apis/knowledgeBase';
import type { KnowledgeBaseModel } from '../../../apis/knowledgeTypes';

/** 列表控制器 */
export interface KnowledgeBaseListController {
  /** 当前页数据 */
  list: KnowledgeBaseModel[];
  /** 总数 */
  total: number;
  /** 加载中 */
  loading: boolean;
  /** 当前页码 */
  page: number;
  /** 每页条数 */
  pageSize: number;
  /** 搜索关键词 */
  searchName: string;
  /** 当前分组 */
  selectedGroupId?: string;
  /** 搜索 */
  onSearch: (value: string) => void;
  /** 切换分组 */
  onSelectGroup: (groupId?: string) => void;
  /** 翻页 */
  onPageChange: (page: number, pageSize: number) => void;
  /** 刷新当前条件 */
  refresh: () => void;
}

/** 知识库列表状态 Hook */
export function useKnowledgeBaseList(): KnowledgeBaseListController {
  const [list, setList] = useState<KnowledgeBaseModel[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchName, setSearchName] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string | undefined>();

  const [, fetchList] = useKnowledgeBaseListPage();
  const fetchRef = useRef(fetchList);
  fetchRef.current = fetchList;
  const filterRef = useRef({ page, pageSize, searchName, selectedGroupId });
  filterRef.current = { page, pageSize, searchName, selectedGroupId };

  /** 按给定筛选条件加载列表 */
  const load = useCallback(
    async (next: {
      page?: number;
      pageSize?: number;
      searchName?: string;
      selectedGroupId?: string;
    }): Promise<void> => {
      setLoading(true);
      try {
        const result = await fetchRef.current({
          data: {
            page: next.page ?? filterRef.current.page,
            pageSize: next.pageSize ?? filterRef.current.pageSize,
            name: next.searchName || undefined,
            groupId: next.selectedGroupId,
          },
        });
        setList(result?.data?.list ?? []);
        setTotal(result?.data?.total ?? 0);
      } catch {
        setList([]);
        setTotal(0);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  /** 首屏加载 */
  useEffect(() => {
    void load({ page: 1, pageSize: 20 });
  }, [load]);

  /** 搜索 */
  const onSearch = useCallback(
    (value: string): void => {
      setSearchName(value);
      setPage(1);
      void load({ page: 1, searchName: value, selectedGroupId });
    },
    [load, selectedGroupId],
  );

  /** 切换分组 */
  const onSelectGroup = useCallback(
    (groupId?: string): void => {
      setSelectedGroupId(groupId);
      setPage(1);
      void load({ page: 1, selectedGroupId: groupId, searchName });
    },
    [load, searchName],
  );

  /** 翻页 */
  const onPageChange = useCallback(
    (nextPage: number, nextSize: number): void => {
      setPage(nextPage);
      setPageSize(nextSize);
      void load({ page: nextPage, pageSize: nextSize });
    },
    [load],
  );

  /** 刷新当前条件 */
  const refresh = useCallback((): void => {
    void load({
      page: filterRef.current.page,
      pageSize: filterRef.current.pageSize,
      searchName: filterRef.current.searchName,
      selectedGroupId: filterRef.current.selectedGroupId,
    });
  }, [load]);

  return {
    list,
    total,
    loading,
    page,
    pageSize,
    searchName,
    selectedGroupId,
    onSearch,
    onSelectGroup,
    onPageChange,
    refresh,
  };
}
