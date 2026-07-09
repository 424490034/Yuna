import React, { useEffect } from 'react';
import styled from 'styled-components';
import { Spin, Tooltip } from 'antd';
import { useAIKnowledgeChunkList } from '../../../../../../apis/ai/knowledge';
import { FontSize } from '../../../../../../styles/FontSize';
import { Color } from '../../../../../../styles/Color';
import { Empty } from '../../../../../../components/Empty';

type KnowledgeChunkListProps = {
  itemId: string;
};

export const KnowledgeChunkList = ({ itemId }: KnowledgeChunkListProps) => {
  const [{ data, loading }, fetch] = useAIKnowledgeChunkList();

  // info 打开时加载分块数据
  useEffect(() => {
    fetch({
      data: { itemId },
    });
  }, [itemId, fetch]);

  const chunks = data || [];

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
    </ChunkListWrapper>
  );
};

const ChunkListWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
  max-height: 300px;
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