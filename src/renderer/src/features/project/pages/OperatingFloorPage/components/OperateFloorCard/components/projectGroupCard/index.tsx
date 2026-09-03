// info 项目集视图容器（左卡片网格 + 右侧详情/编辑面板，面板默认不展示、新增/编辑/查看时滑入）
import React, { useCallback, useMemo, useState } from 'react';
import { Col, Empty, Pagination, PaginationProps, Row, Tooltip } from 'antd';
import {
  PlusCircleOutlined,
  SyncOutlined,
  AppstoreAddOutlined,
  CloseOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { useDebouncedCallback } from 'use-debounce';
import {
  useProjectGroupList,
  useCreateProjectGroup,
  useEditProjectGroup,
  useDelProjectGroup,
} from '../../../../../../apis/project';
import { useMessage } from '../../../../../../../../hooks/useMessage';
import { Spinner } from '../../../../../../../../components/Spinner';
import { Input } from '../../../../../../../../components/Form';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import type {
  EditProjectGroupRequest,
  ProjectGroupListItem,
} from '../../../../../../../../../../main/utils/nodeServer/types/project/groupTypes';
import { GroupCard } from './components/GroupCard';
import { GroupDetailPanel } from './components/GroupDetailPanel';
import { GroupEditPanel } from './components/GroupEditPanel';
import {
  LeftArea,
  PageLayout,
  PanelCloseRow,
  SidePanel,
  Title,
  TitleAction,
  TitleWrapper,
} from './listStyles';

const { Search } = Input;

// info 编辑弹窗提交入参（与 EditProjectGroupRequest 形状一致）
type SubmitRequest = EditProjectGroupRequest;

// info 面板模式（hidden=不展示 / detail=详情 / edit=编辑）
type PanelMode = 'hidden' | 'detail' | 'edit';

/** 项目集视图容器 */
export const ProjectGroupCard = () => {
  // info 全局消息与确认
  const { success, confirm } = useMessage();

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

  // info 创建/编辑/删除请求触发器
  const [, createGroup] = useCreateProjectGroup();
  const [, editGroup] = useEditProjectGroup();
  const [, delGroup] = useDelProjectGroup();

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

  return (
    <PageLayout>
      {/* 左侧网格区 */}
      <LeftArea className="win11Scroll">
        <InnerWrapper>
          {/* 标题行：标题 + 搜索/刷新/新建 */}
          <TitleWrapper>
            <Title>项目集</Title>
            <TitleAction>
              <Search
                value={keyword}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setKeyword(e.target.value);
                }}
                allowClear
                placeholder="按名称搜索"
                onSearch={(value: string) => {
                  setKeyword(value);
                  handleSearch(value);
                }}
                enterButton
                loading={loading}
              />
              <Tooltip title="刷新">
                <SyncOutlined
                  className="action"
                  spin={loading}
                  onClick={() => refetch()}
                />
              </Tooltip>
              <Tooltip title="新建项目集">
                <PlusCircleOutlined className="action" onClick={handleCreate} />
              </Tooltip>
            </TitleAction>
          </TitleWrapper>
          {/* 卡片网格 */}
          <Spinner loading={loading} style={{ flex: 1 }}>
            <StyledRow gutter={16}>
              {groupList.length > 0 ? (
                <>
                  {groupList.map((group) => (
                    <Col
                      xs={{ flex: '100%' }}
                      sm={{ flex: '50%' }}
                      md={{ flex: '40%' }}
                      lg={{ flex: '20%' }}
                      key={group.id}
                      style={{ marginBottom: 12 }}
                    >
                      <GroupCard
                        group={group}
                        onEdit={handleEdit}
                        onDelete={handleDelete}
                        onOpen={handleOpenDetail}
                      />
                    </Col>
                  ))}
                  {/* 新建入口卡片 */}
                  <Col
                    xs={{ flex: '100%' }}
                    sm={{ flex: '50%' }}
                    md={{ flex: '40%' }}
                    lg={{ flex: '20%' }}
                    style={{ marginBottom: 12 }}
                  >
                    <CreateCardWrapper onClick={handleCreate}>
                      <AppstoreAddOutlined />
                      <span>新建项目集</span>
                    </CreateCardWrapper>
                  </Col>
                </>
              ) : (
                // info 空态引导
                <EmptyWrapper span={24}>
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="暂无项目集"
                  />
                  <CreateCardWrapper onClick={handleCreate}>
                    <AppstoreAddOutlined />
                    <span>创建项目集</span>
                  </CreateCardWrapper>
                </EmptyWrapper>
              )}
            </StyledRow>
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
        </InnerWrapper>
      </LeftArea>
      {/* 右侧面板（默认不展示，滑入过渡） */}
      <SidePanel $visible={panelMode !== 'hidden'}>
        {panelMode !== 'hidden' && (
          <>
            {/* 面板关闭行 */}
            <PanelCloseRow>
              <span className="action-item" onClick={handleClosePanel}>
                <CloseOutlined />
              </span>
            </PanelCloseRow>
            {/* 详情态 / 编辑态 */}
            {panelMode === 'detail' && activeGroup ? (
              <GroupDetailPanel
                groupId={activeGroup.id}
                onEdit={handleEditFromDetail}
                onDelete={handleDelete}
              />
            ) : (
              <GroupEditPanel
                editing={
                  activeGroup
                    ? {
                        id: activeGroup.id,
                        name: activeGroup.name,
                        description: activeGroup.description,
                      }
                    : null
                }
                openSignal={openSignal}
                onSubmit={handleSubmit}
                onCancel={handleClosePanel}
              />
            )}
          </>
        )}
      </SidePanel>
    </PageLayout>
  );
};

// info 左区内边距容器
const InnerWrapper = styled.div`
  padding: 24px;
  height: 100%;
`;

// info 网格行
const StyledRow = styled(Row)``;

// info 空态容器
const EmptyWrapper = styled(Col)`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 300px;
  gap: 12px;
`;

// info 新建入口卡片（虚线边框，hover 主色）
const CreateCardWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 140px;
  border: 1px dashed ${Color.BorderColor};
  border-radius: 8px;
  cursor: pointer;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  transition: border-color 0.2s ease-out;

  // info hover 主色
  &:hover {
    border-color: ${Color.TextHoverColor};
    color: ${Color.TextHoverColor};
  }
`;
