import React, { useEffect, useState, useCallback } from 'react';
import styled from 'styled-components';
import { Pagination, Spin, Tooltip } from 'antd';
import { useAIKnowledgeChunkList } from '../../../../../../apis/ai/knowledge';
import { FontSize } from '../../../../../../styles/FontSize';
import { Color } from '../../../../../../styles/Color';
import { Empty } from '../../../../../../components/Empty';

type KnowledgeChunkListProps = {
  itemId: string;
  pageSize?: number;
};

const DEFAULT_PAGE_SIZE = 10;

export const KnowledgeChunkList = ({ itemId, pageSize = DEFAULT_PAGE_SIZE }: KnowledgeChunkListProps) => {
  const [page, setPage] = useState(1);
  const [{ data, loading }, fetch] = useAIKnowledgeChunkList();

  // info 加载分块数据
  const fetchData = useCallback(() => {
    fetch({
      data: { itemId, page, pageSize },
    });
  }, [itemId, page, pageSize, fetch]);

  // info 当 itemId 或 page 变化时重新获取数据
  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const chunks = data?.chunks || [];
  const total = data?.total || 0;

  if (loading) {
    return (
      <SpinWrapper>
        <Spin size="small" />
      </SpinWrapper>
    );
  }

  if (chunks.length === 0) {
    return <Empty title="暂无分块数据" />;
  }

  return (
    <ChunkListWrapper>
      {chunks.map((chunk) => (
        <ChunkCard key={chunk.id}>
          <ChunkHeader>
            <ChunkIndex>#{chunk.chunkIndex + 1}</ChunkIndex>
            <ChunkTokens>
              <Tooltip title="Token 数量">
                <span>{chunk.tokenCount} tokens</span>
              </Tooltip>
            </ChunkTokens>
          </ChunkHeader>
          <ChunkContent>{chunk.content}</ChunkContent>
        </ChunkCard>
      ))}
      {total > pageSize && (
        <PaginationWrapper>
          <Pagination
            size="small"
            current={page}
            total={total}
            pageSize={pageSize}
            onChange={(p) => setPage(p)}
            showTotal={(t) => `${t} 块`}
          />
        </PaginationWrapper>
      )}
    </ChunkListWrapper>
  );
};

const ChunkListWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
  max-height: 400px;
  overflow-y: auto;
`;

const SpinWrapper = styled.div`
  display: flex;
  justify-content: center;
  padding: 16px;
`;

const ChunkCard = styled.div`
  background: rgba(255, 255, 255, 0.6);
  border-radius: 8px;
  padding: 10px 12px;
  border: 1px solid ${Color.BorderColor || 'rgba(0,0,0,0.04)'};
`;

const ChunkHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
`;

const ChunkIndex = styled.span`
  font-size: ${FontSize.Small};
  font-weight: 600;
  color: ${Color.Primary};
`;

const ChunkTokens = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

const ChunkContent = styled.div`
  font-size: ${FontSize.Medium};
  color: ${Color.TextColor};
  line-height: 1.6;
  word-break: break-word;
  white-space: pre-wrap;
  max-height: 120px;
  overflow-y: auto;
`;

const PaginationWrapper = styled.div`
  display: flex;
  justify-content: center;
  padding-top: 8px;
`;