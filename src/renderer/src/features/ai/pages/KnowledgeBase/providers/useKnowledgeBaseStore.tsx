import React, {
  ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import {
  useAIKnowledgeList,
  AIKnowledgeModel,
} from '../../../../../apis/ai/knowledge';

type KnowledgeBaseStoreProviderProps = {
  children: ReactNode;
};

type KnowledgeBaseStore = {
  list: AIKnowledgeModel[];
  loading: boolean;
  page: number;
  pageSize: number;
  total: number;
  searchName: string;
  onUpdateSearchName: (value: string) => void;
  onPageChange: (page: number, pageSize: number) => void;
  refresh: () => void;
  editingItem?: AIKnowledgeModel;
  onUpdateEditingItem: (item?: AIKnowledgeModel) => void;
  modalOpen: boolean;
  onUpdateModalOpen: (open: boolean) => void;
  // info 详情面板
  detailBaseId?: number;
  detailPanelOpen: boolean;
  onOpenDetail: (baseId: number) => void;
  onCloseDetail: () => void;
  // info 分组筛选
  selectedGroupId?: string;
  onSelectGroup: (groupId?: string) => void;
};

const InitialKnowledgeBaseStore: KnowledgeBaseStore = {
  list: [],
  loading: false,
  page: 1,
  pageSize: 20,
  total: 0,
  searchName: '',
  onUpdateSearchName: () => {},
  onPageChange: () => {},
  refresh: () => {},
  editingItem: undefined,
  onUpdateEditingItem: () => {},
  modalOpen: false,
  onUpdateModalOpen: () => {},
  detailBaseId: undefined,
  detailPanelOpen: false,
  onOpenDetail: () => {},
  onCloseDetail: () => {},
  selectedGroupId: undefined,
  onSelectGroup: () => {},
};

const KnowledgeBaseStoreContext = React.createContext<KnowledgeBaseStore>(
  InitialKnowledgeBaseStore,
);

export const KnowledgeBaseStoreProvider = ({
  children,
}: KnowledgeBaseStoreProviderProps) => {
  const [{ data, loading, pagination }, fetch] = useAIKnowledgeList({
    page: 1,
    pageSize: 20,
  });

  const [searchName, setSearchName] = useState<string>('');
  const [editingItem, setEditingItem] = useState<
    AIKnowledgeModel | undefined
  >();
  const [modalOpen, setModalOpen] = useState(false);

  // info 详情面板状态
  const [detailBaseId, setDetailBaseId] = useState<number | undefined>();
  const [detailPanelOpen, setDetailPanelOpen] = useState(false);

  // info 分组筛选状态
  const [selectedGroupId, setSelectedGroupId] = useState<string | undefined>();

  const list = useMemo(() => {
    return data?.list || [];
  }, [data]);

  const handleUpdateSearchName = useCallback(
    (value: string) => {
      setSearchName(value);
      fetch({
        data: {
          page: 1,
          pageSize: pagination.pageSize,
          name: value,
          groupId: selectedGroupId,
        },
      });
    },
    [fetch, pagination.pageSize, selectedGroupId],
  );

  const handlePageChange = useCallback(
    (page: number, pageSize: number) => {
      fetch({
        data: {
          page,
          pageSize,
          name: searchName,
          groupId: selectedGroupId,
        },
      });
    },
    [fetch, searchName, selectedGroupId],
  );

  const handleRefresh = useCallback(() => {
    fetch({
      data: {
        page: pagination.current || 1,
        pageSize: pagination.pageSize,
        name: searchName,
        groupId: selectedGroupId,
      },
    });
  }, [fetch, pagination, searchName, selectedGroupId]);

  // info 选择分组
  const handleSelectGroup = useCallback(
    (groupId?: string) => {
      setSelectedGroupId(groupId);
      fetch({
        data: {
          page: 1,
          pageSize: pagination.pageSize,
          name: searchName,
          groupId,
        },
      });
    },
    [fetch, pagination.pageSize, searchName],
  );

  // info 打开详情面板
  const handleOpenDetail = useCallback((baseId: number) => {
    setDetailBaseId(baseId);
    setDetailPanelOpen(true);
  }, []);

  // info 关闭详情面板
  const handleCloseDetail = useCallback(() => {
    setDetailPanelOpen(false);
    setDetailBaseId(undefined);
  }, []);

  const storeValue: KnowledgeBaseStore = {
    list,
    loading,
    page: pagination.current,
    pageSize: pagination.pageSize,
    total: pagination.total,
    searchName,
    onUpdateSearchName: handleUpdateSearchName,
    onPageChange: handlePageChange,
    refresh: handleRefresh,
    editingItem,
    onUpdateEditingItem: setEditingItem,
    modalOpen,
    onUpdateModalOpen: setModalOpen,
    detailBaseId,
    detailPanelOpen,
    onOpenDetail: handleOpenDetail,
    onCloseDetail: handleCloseDetail,
    selectedGroupId,
    onSelectGroup: handleSelectGroup,
  };

  return (
    <KnowledgeBaseStoreContext.Provider value={storeValue}>
      {children}
    </KnowledgeBaseStoreContext.Provider>
  );
};

export const useKnowledgeBaseStoreContext = () =>
  useContext(KnowledgeBaseStoreContext);