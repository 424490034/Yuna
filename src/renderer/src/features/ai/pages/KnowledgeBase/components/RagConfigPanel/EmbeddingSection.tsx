import React from 'react';
import styled from 'styled-components';
import { Input, Tag } from 'antd';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';
import LocalEmbeddingDownloadButton from '../KnowledgeOperateModal/LocalEmbeddingDownloadButton';

// info 嵌入模型配置段落 Props
interface EmbeddingSectionProps {
  embeddingModelId: string | null;
  onEmbeddingModelChange: (embeddingModelId: string | null) => void;
  // info 本地模型下载完成时，同时选择并保存
  onLocalEmbeddingDownloaded: (embeddingModelId: string) => void;
}

// info 嵌入模型配置段落
const EmbeddingSection = ({
  embeddingModelId,
  onEmbeddingModelChange,
  onLocalEmbeddingDownloaded,
}: EmbeddingSectionProps) => {
  return (
    <Section>
      <SectionTitle>
        嵌入模型
        <HintIcon>
          <Tag color="blue" style={{ marginLeft: 8, fontSize: 10 }}>
            {embeddingModelId ? '已配置' : '未配置'}
          </Tag>
        </HintIcon>
      </SectionTitle>
      <SectionHint>
        嵌入模型将文本转换为向量，用于语义搜索。
        格式：<strong>providerKey/modelId</strong>，例如 openai/text-embedding-3-small。
        不配置则仅使用关键词搜索。
      </SectionHint>
      <Row>
        <Input
          value={embeddingModelId || ''}
          onChange={(e) => onEmbeddingModelChange(e.target.value || null)}
          placeholder="留空则仅使用关键词搜索"
          style={{ flex: 1 }}
        />
        {!embeddingModelId && (
          <LocalEmbeddingDownloadButton onSelected={onLocalEmbeddingDownloaded} />
        )}
      </Row>
    </Section>
  );
};

export default EmbeddingSection;

// info 样式定义
const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const SectionTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 600;
  color: ${Color.TextColor};
  display: flex;
  align-items: center;
`;

const HintIcon = styled.span`
  display: inline-flex;
  align-items: center;
`;

const SectionHint = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.5;
  margin: 0;
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;