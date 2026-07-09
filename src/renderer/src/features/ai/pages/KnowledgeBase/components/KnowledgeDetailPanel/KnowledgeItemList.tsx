import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Tag, Tooltip, Pagination } from 'antd';
import { FileTextOutlined, FolderOutlined, DownOutlined, RightOutlined } from '@ant-design/icons';
import { useAIKnowledgeItemList } from '../../../../../../apis/ai/knowledge';
import { KnowledgeChunkList } from './KnowledgeChunkList';
import { FontSize } from '../../../../../../styles/FontSize';
import { Color } from '../../../../../../styles/Color';
import { Empty } from '../../../../../../components/Empty';
import { Spinner } from '../../../../../../components/Spinner';

type KnowledgeItemListProps = {
  baseId: number;
};

// info 状态对应的显示标签信息
const STATUS_CONFIG: Record<string, { color: string; text: string }> = {
  idle: { color: 'default', text: '待处理' },
  reading: { color: 'processing', text: '读取中' },
  embedding: { color: 'processing', text: '嵌入中' },
  completed: { color: 'success', text: '已完成' },
  failed: { color: 'error', text: '失败' },
};

export const KnowledgeItemList = ({ baseId }: KnowledgeItemListProps) => {
  const [{ data, loading }, fetch] = useAIKnowledgeItemList({
    baseId,
    page: 1,
    pageSize: 20,
  });

  // info 当前展开的知识项 ID
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);

  const items = data?.list || [];
  const total = Number(data?.total) || 0;
  const currentPage = Number(data?.page) || 1;
  const pageSize = Number(data?.pageSize) || 20;

  const handleToggleExpand = useCallback(
    (itemId: string) => {
      setExpandedItemId((prev) => (prev === itemId ? null : itemId));
    },
    [],
  );

  // info 分页变化处理
  const handlePageChange = useCallback(
    (page: number, size: number) => {
      fetch({
        data: { baseId, page, pageSize: size },
      });
    },
    [baseId, fetch],
  );

  return (
    <ItemListWrapper>
      <Spinner loading={loading}>
        {items.length > 0 ? (
          items.map((item) => (
            <ItemRow key={item.id}>
              <ItemMain onClick={() => handleToggleExpand(item.id)}>
                <ExpandIcon>
                  {expandedItemId === item.id ? (
                    <DownOutlined />
                  ) : (
                    <RightOutlined />
                  )}
                </ExpandIcon>
                <ItemTypeIcon>
                  {item.type === 'directory' ? (
                    <FolderOutlined />
                  ) : (
                    <FileTextOutlined />
                  )}
                </ItemTypeIcon>
                <ItemInfo>
                  <ItemName>{item.name}</ItemName>
                  <ItemPath>{item.path}</ItemPath>
                </ItemInfo>
                <ItemMeta>
                  <Tag color={STATUS_CONFIG[item.status]?.color}>
                    {STATUS_CONFIG[item.status]?.text || item.status}
                  </Tag>
                  <ChunkCount>
                    {item.chunkCount} 个分块
                  </ChunkCount>
                  {item.error && (
                    <Tooltip title={item.error}>
                      <ErrorTag color="error">错误</ErrorTag>
                    </Tooltip>
                  )}
                </ItemMeta>
              </ItemMain>
              {/* info 展开的分块列表 */}
              {expandedItemId === item.id && (
                <ChunkExpandArea>
                  <KnowledgeChunkList itemId={item.id} />
                </ChunkExpandArea>
              )}
            </ItemRow>
          ))
        ) : (
          <Empty title="暂无知识项，请先更新目录" />
        )}
      </Spinner>
      {/* info 知识项分页器 */}
      {total > pageSize && (
        <PaginationWrapper>
          <Pagination
            size="small"
            current={currentPage}
            total={total}
            pageSize={pageSize}
            onChange={handlePageChange}
            showTotal={(t) => `共 ${t} 条`}
          />
        </PaginationWrapper>
      )}
    </ItemListWrapper>
  );
};

const ItemListWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
`;

const ItemRow = styled.div`
  border: 1px solid ${Color.BorderColor || 'rgba(0,0,0,0.06)'};
  border-radius: 10px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.5);
  transition: all 0.2s ease;

  &:hover {
    background: rgba(255, 255, 255, 0.8);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
  }
`;

const ItemMain = styled.div`
  display: flex;
  align-items: center;
  padding: 12px 16px;
  cursor: pointer;
  gap: 10px;
`;

const ExpandIcon = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  width: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const ItemTypeIcon = styled.span`
  font-size: 16px;
  color: ${Color.Primary};
`;

const ItemInfo = styled.div`
  flex: 1;
  min-width: 0;
`;

const ItemName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 500;
  color: ${Color.TextColor};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const ItemPath = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
`;

const ItemMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
`;

const ChunkCount = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

const ErrorTag = styled(Tag)`
  cursor: pointer;
`;

const ChunkExpandArea = styled.div`
  padding: 0 16px 12px;
  border-top: 1px solid ${Color.BorderColor || 'rgba(0,0,0,0.04)'};
`;

const PaginationWrapper = styled.div`
  display: flex;
  justify-content: center;
  padding-top: 8px;
`;