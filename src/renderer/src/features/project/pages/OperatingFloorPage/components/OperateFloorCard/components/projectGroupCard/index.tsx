// info 项目集视图容器（组装：状态与请求 + 页头/内容三态/右侧面板子组件）
import React, { useCallback, useMemo, useState } from 'react';
import { Pagination, PaginationProps } from 'antd';
import { useDebouncedCallback } from 'use-debounce';
import {
  useCreateProjectGroup,
  useDelProjectGroup,
  useEditProjectGroup,
  useProjectGroupList,
  useTopProjectGroup,
} from '../../../../../../apis/project';
import { Storage } from '../../../../../../../../utils/storage';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import { Spinner } from '../../../../../../../../components/Spinner';
import type {
  EditProjectGroupRequest,
  ProjectGroupListItem,
} from '../../../../../../../../../../main/utils/nodeServer/types/project/groupTypes';
import { GroupContentView } from './components/GroupContentView';
import { GroupHeader } from './components/GroupHeader';
import type { PanelMode } from './components/GroupSidePanel';
import { GroupSidePanel } from './components/GroupSidePanel';
import { ProjectGroupViewMode } from './components/ViewSwitcher';
import { LeftArea, PageLayout } from './listStyles';

// info 编辑弹窗提交入参（与 EditProjectGroupRequest 形状一致）
type SubmitRequest = EditProjectGroupRequest;

/** 项目集视图容器 */
export const ProjectGroupCard = () => {
  // info 全局消息与确认
  const { success, confirm, error } = useMessage();

  // info 项目集分页列表（pagination 由 usePageRequest 附加）
  const [{ data, loading, pagination }, refetch] = useProjectGroupList();

  // info 搜索关键字
  const [keyword, setKeyword] = useState('');

  // info 右侧面板模式（默认不展示）
  const [panelMode, setPanelMode] = useState<PanelMode>('hidden');

  // info 面板目标组（详情态/编辑态共享；编辑态 null = 新建）
  const [activeGroup, setActiveGroup] = useState<ProjectGroupListItem | null>(
    null,
  );

  // info 面板打开信号（重复打开同一编辑目标时重置面板内部状态）
  const [openSignal, setOpenSignal] = useState(0);

  // info 视图模式（Storage 记忆，默认网格）
  const [viewMode, setViewMode] = useState<ProjectGroupViewMode>(() =>
    Storage.get<ProjectGroupViewMode>('projectGroupViewMode', 'grid'),
  );

  // info 置顶请求进行中的组 id
  const [topLoadingId, setTopLoadingId] = useState<number | null>(null);

  // info 创建/编辑/删除/置顶请求触发器
  const [, createGroup] = useCreateProjectGroup();
  const [, editGroup] = useEditProjectGroup();
  const [, delGroup] = useDelProjectGroup();
  const [, topGroup] = useTopProjectGroup();

  // info 项目集列表
  const groupList = useMemo(() => data?.list ?? [], [data?.list]);

  // info 搜索（防抖）
  const handleSearch = useDebouncedCallback(
    (value: string) => {
      refetch({
        data: {
          page: 1,
          pageSize: 20,
          keyword: value || undefined,
        },
      });
    },
    300,
    { leading: false, trailing: true },
  );

  // info 分页切换
  const handlePageChange: PaginationProps['onChange'] = (page, pageSize) => {
    refetch({
      data: {
        page,
        pageSize,
        keyword: keyword || undefined,
      },
    });
  };

  // info 打开详情面板（点击卡片）
  const handleOpenDetail = useCallback((group: ProjectGroupListItem) => {
    setActiveGroup(group);
    setPanelMode('detail');
    setOpenSignal((signal) => signal + 1);
  }, []);

  // info 从详情切换到编辑面板
  const handleEditFromDetail = useCallback(() => {
    setPanelMode('edit');
    setOpenSignal((signal) => signal + 1);
  }, []);

  // info 打开新建面板（编辑目标为 null）
  const handleCreate = useCallback(() => {
    setActiveGroup(null);
    setPanelMode('edit');
    setOpenSignal((signal) => signal + 1);
  }, []);

  // info 打开编辑面板（卡片操作）
  const handleEdit = useCallback((group: ProjectGroupListItem) => {
    setActiveGroup(group);
    setPanelMode('edit');
    setOpenSignal((signal) => signal + 1);
  }, []);

  // info 收起面板
  const handleClosePanel = useCallback(() => setPanelMode('hidden'), []);

  // info 切换视图并持久化
  const handleViewModeChange = useCallback((mode: ProjectGroupViewMode) => {
    setViewMode(mode);
    Storage.set('projectGroupViewMode', mode);
  }, []);

  // info 提交创建/编辑（弹窗内已做完整性校验），成功后收起面板并刷新列表
  const handleSubmit = useCallback(
    async (req: SubmitRequest) => {
      if (req.id) {
        // info 编辑走全量覆盖
        await editGroup({ data: req });
        success('项目集已更新');
      } else {
        // info 新建
        await createGroup({ data: req });
        success('项目集已创建');
      }
      handleClosePanel();
      refetch();
    },
    [createGroup, editGroup, success, refetch, handleClosePanel],
  );

  // info 删除项目集（确认提示仅解绑），成功后收起面板并刷新；支持卡片直删（入参 group）与详情面板删除（activeGroup 兜底）
  const handleDelete = useCallback(
    (group?: ProjectGroupListItem) => {
      const target = group ?? activeGroup;
      if (!target) return;
      confirm({
        title: '确定删除该项目集?',
        content: '删除项目集仅解除项目绑定关系，不会删除项目本身',
        okText: '确定删除',
        okType: 'danger',
        onOk: async () => {
          await delGroup({ data: { id: target.id } });
          success('项目集已删除');
          handleClosePanel();
          refetch();
        },
      });
    },
    [activeGroup, confirm, delGroup, success, refetch, handleClosePanel],
  );

  // info 切换置顶（成功后刷新列表并同步详情态 activeGroup）
  const handleToggleTop = useCallback(
    async (id: number, next: 0 | 1) => {
      setTopLoadingId(id);
      try {
        await topGroup({ data: { id, isTop: next } });
        success(next ? '已置顶' : '已取消置顶');
        setActiveGroup((prev) =>
          prev && prev.id === id ? { ...prev, isTop: next } : prev,
        );
        refetch();
      } catch {
        // info 置顶失败兜底提示（避免静默无反馈）
        error('置顶操作失败');
      } finally {
        setTopLoadingId(null);
      }
    },
    [topGroup, success, error, refetch],
  );

  // info 卡片/列表行置顶入口（星标点击取反）
  const handleCardToggleTop = useCallback(
    (group: ProjectGroupListItem) => {
      handleToggleTop(group.id, group.isTop ? 0 : 1);
    },
    [handleToggleTop],
  );

  // info 视图组件公共回调
  const viewCallbacks = useMemo(
    () => ({
      onOpen: handleOpenDetail,
      onEdit: handleEdit,
      onDelete: handleDelete,
      onToggleTop: handleCardToggleTop,
    }),
    [handleOpenDetail, handleEdit, handleDelete, handleCardToggleTop],
  );

  // info 指定组置顶 loading
  const isTopLoading = useCallback(
    (group: ProjectGroupListItem) => topLoadingId === group.id,
    [topLoadingId],
  );

  return (
    <PageLayout>
      {/* 左侧内容区 */}
      <LeftArea className="win11Scroll">
        {/* 页头：顶栏 + 分区行 */}
        <GroupHeader
          keyword={keyword}
          loading={loading}
          total={pagination.total}
          viewMode={viewMode}
          onKeywordChange={setKeyword}
          onSearch={handleSearch}
          onCreate={handleCreate}
          onRefresh={() => refetch()}
          onViewModeChange={handleViewModeChange}
        />
        {/* 内容区（空态优先于视图分支，三态渲染在 GroupContentView） */}
        <Spinner loading={loading}>
          <GroupContentView
            groupList={groupList}
            viewMode={viewMode}
            viewCallbacks={viewCallbacks}
            isTopLoading={isTopLoading}
            onCreate={handleCreate}
          />
          {/* 分页 */}
          {pagination.total > 0 ? (
            <Pagination
              showSizeChanger
              align="end"
              onChange={handlePageChange}
              current={+pagination.current}
              total={+pagination.total}
              pageSize={+pagination.pageSize}
              showTotal={(total) => `共 ${total} 条`}
            />
          ) : (
            <span />
          )}
        </Spinner>
      </LeftArea>
      {/* 右侧面板（默认不展示，滑入过渡） */}
      <GroupSidePanel
        panelMode={panelMode}
        activeGroup={activeGroup}
        openSignal={openSignal}
        topLoadingId={topLoadingId}
        onClosePanel={handleClosePanel}
        onEditFromDetail={handleEditFromDetail}
        onDelete={handleDelete}
        onToggleTop={handleToggleTop}
        onSubmit={handleSubmit}
      />
    </PageLayout>
  );
};
