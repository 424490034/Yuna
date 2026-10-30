import React, { useCallback } from 'react';
import styled, { keyframes } from 'styled-components';
import {
  Button,
  Dropdown,
  Modal as AntdModal,
  Pagination,
  PaginationProps,
  Popconfirm,
  Space,
  Tag,
  Tooltip,
} from 'antd';
import { EditOutlined, DeleteOutlined, FolderOutlined } from '@ant-design/icons';
import { useKnowledgeBaseStoreContext } from '../providers/useKnowledgeBaseStore';
import { Spinner } from '../../../../../components/Spinner';
import { Empty } from '../../../../../components/Empty';
import { AIKnowledgeModel } from '../../../../../apis/ai/knowledge';
import { useAIKnowledgeDel, useAIKnowledgeEdit } from '../../../../../apis/ai/knowledge';
import { useMessage } from '../../../../../hooks/useMessage';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { useDebouncedCallback } from 'use-debounce';
import { FontSize } from '../../../../../styles/FontSize';
import { Color } from '../../../../../styles/Color';
import { useProjectOpenExplorer } from '../../../../../apis/basicsOrder';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';

// info 搜索模式中文映射
const SEARCH_MODE_LABELS: Record<string, string> = {
  hybrid: '混合搜索',
  vector: '向量搜索',
  keyword: '关键词搜索',
};

export const KnowledgeListCard = () => {
  const [, openExplorer] = useProjectOpenExplorer();

  const {
    list,
    loading,
    page,
    pageSize,
    total,
    onPageChange,
    onUpdateEditingItem,
    onUpdateModalOpen,
    refresh,
    onOpenDetail,
    groups,
  } = useKnowledgeBaseStoreContext();

  const [{ loading: delLoading }, delKnowledge] = useAIKnowledgeDel({
    id: 0,
  });
  const [{ loading: moveLoading }, editKnowledge] = useAIKnowledgeEdit({
    id: 0,
  });

  const { success } = useMessage();

  // info 当前窗口容器 ID：静态 confirm 需挂到该容器
  const { containerId } = useWindowWrapperConfigContext();

  const handleEdit = useCallback(
    (item: AIKnowledgeModel) => {
      onUpdateEditingItem(item);
      onUpdateModalOpen(true);
    },
    [onUpdateEditingItem, onUpdateModalOpen],
  );

  const handleDel = useDebouncedCallback(
    async (item: AIKnowledgeModel) => {
      await delKnowledge({
        data: {
          id: item.id,
        },
      });
      success('删除成功');
      refresh();
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  // info 移动知识库到指定分组
  const handleMoveToGroup = useCallback(
    async (baseId: number, groupId?: string) => {
      try {
        await editKnowledge({
          data: { id: baseId, groupId },
        });
        success('移动成功');
        refresh();
      } catch (_err) {
        // info 静默失败
      }
    },
    [editKnowledge, success, refresh],
  );

  // info 构建知识库卡片右键菜单项
  const getCardMenuItems = useCallback(
    (item: AIKnowledgeModel) => {
      const moveItems = [
        {
          key: 'move_none',
          label: '未分组',
          icon: <FolderOutlined />,
          onClick: () => handleMoveToGroup(item.id, undefined),
        },
        ...(item.groupId ? [] : [{ type: 'divider' as const }]),
        ...groups.map((g) => ({
          key: `move_${g.id}`,
          label: g.name,
          icon: <FolderOutlined />,
          onClick: () => handleMoveToGroup(item.id, g.id),
        })),
      ];

      return [
        {
          key: 'edit',
          icon: <EditOutlined />,
          label: '编辑',
          onClick: () => handleEdit(item),
        },
        {
          key: 'delete',
          icon: <DeleteOutlined />,
          label: '删除',
          danger: true,
          onClick: () => {
            AntdModal.confirm({
              title: '是否删除当前知识库？',
              onOk: () => handleDel(item),
              okText: '删除',
              cancelText: '取消',
              okType: 'danger',
              getContainer: () =>
                containerId
                  ? (document.querySelector(`#${containerId}`) as HTMLElement)
                  : document.body,
            });
          },
        },
        { type: 'divider' as const },
        {
          key: 'move',
          label: '移动到...',
          icon: <FolderOutlined />,
          children: moveItems,
        },
      ];
    },
    [handleEdit, handleDel, handleMoveToGroup, groups, containerId],
  );

  const handlePageChange: PaginationProps['onChange'] = useCallback(
    (pageNum: number, size: number) => {
      onPageChange(pageNum, size);
    },
    [onPageChange],
  );

  const handleOpenExplorer = useCallback(
    (path: string) => {
      openExplorer({
        data: {
          projectLocalPath: path,
          isSelect: true,
        },
      });
    },
    [openExplorer],
  );

  return (
    <Wrapper>
      <Spinner
        loading={loading || delLoading || moveLoading}
        style={{
          flex: 1,
          overflow: 'hidden',
        }}
      >
        <ListWrapper className="win11Scroll">
          {list.length > 0 ? (
            list.map((item) => (
              <Dropdown
                key={item.id}
                trigger={['contextMenu']}
                menu={{ items: getCardMenuItems(item) }}
              >
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <span>{item.name}</span>
                    </CardTitle>
                    <CardActions>
                      <Button
                        size="middle"
                        shape="round"
                        onClick={() => onOpenDetail(item.id)}
                      >
                        查看详情
                      </Button>
                      <Button
                        size="middle"
                        onClick={() => handleEdit(item)}
                        shape="round"
                      >
                        编辑
                      </Button>
                      <Popconfirm
                        getPopupContainer={getAiWindowContainer}
                        title="是否删除当前知识库？"
                        onConfirm={() => handleDel(item)}
                        okText="删除"
                        cancelText="取消"
                        okType="danger"
                      >
                        <Button size="middle" danger shape="round">
                          删除
                        </Button>
                      </Popconfirm>
                    </CardActions>
                  </CardHeader>
                  {item.description && <CardDesc>{item.description}</CardDesc>}
                  <CardMeta>
                    <Space>
                      根目录：
                      <Tooltip title={item.rootPath}>
                        <PathText
                          onClick={() => handleOpenExplorer(item.rootPath)}
                          style={{
                            color: Color.Primary,
                          }}
                        >
                          {item.rootPath}
                        </PathText>
                      </Tooltip>
                    </Space>
                    {/* info RAG 配置元数据标签 */}
                    <RagTags>
                      <Tag color="blue">分块: {item.chunkSize} / 重叠: {item.chunkOverlap}</Tag>
                      <Tag color="purple">
                        搜索: {SEARCH_MODE_LABELS[item.searchMode] || item.searchMode}
                      </Tag>
                      <Tag color="green">阈值: {item.threshold}</Tag>
                      <Tag color="orange">返回: {item.documentCount} 条</Tag>
                    </RagTags>
                  </CardMeta>
                </Card>
              </Dropdown>
            ))
          ) : (
            <Empty title="暂无知识库" />
          )}
        </ListWrapper>
        <>
          {total > 0 && (
            <PaginationWrapper>
              <Pagination
                showSizeChanger
                current={page}
                total={total}
                pageSize={pageSize}
                onChange={handlePageChange}
                showTotal={(totalNum) => `共 ${totalNum} 条`}
              />
            </PaginationWrapper>
          )}
        </>
      </Spinner>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  overflow: auto;
  padding: 0 32px 32px;
  position: relative;
  flex: 1;
`;

const ListWrapper = styled.div`
  padding: 0 0 16px;
`;

const fadeIn = keyframes`
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
`;

const Card = styled.div`
  background: rgba(255, 255, 255, 0.6);
  backdrop-filter: blur(20px);
  border-radius: 16px;
  padding: 24px;
  margin-bottom: 16px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.04);
  transition: all 0.3s cubic-bezier(0.25, 0.1, 0.25, 1);
  border: 1px solid rgba(255, 255, 255, 0.4);
  animation: ${fadeIn} 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) forwards;

  &:hover {
    transform: translateY(-4px);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.08);
    background: rgba(255, 255, 255, 0.8);
    border-color: rgba(255, 255, 255, 0.8);
  }
`;

const CardHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
`;

const CardTitle = styled.div`
  font-size: 18px;
  font-weight: 600;
  color: ${Color.TextColor};
  letter-spacing: -0.3px;
`;

const CardDesc = styled.div`
  font-size: 14px;
  color: ${Color.TextSecondary};
  margin-bottom: 12px;
  line-height: 1.5;
  opacity: 0.8;
`;

const CardMeta = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextColor};
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const CardActions = styled.div`
  display: flex;
  gap: 8px;
`;

const PathText = styled.span`
  word-break: break-all;
  cursor: pointer;
`;

const RagTags = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
`;

const PaginationWrapper = styled.div`
  padding-top: 16px;
  display: flex;
  justify-content: flex-end;
`;
