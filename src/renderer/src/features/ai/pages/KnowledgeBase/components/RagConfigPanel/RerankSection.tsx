import React from 'react';
import styled from 'styled-components';
import { Input, Tag } from 'antd';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

// info 重排序模型配置段落 Props
interface RerankSectionProps {
  rerankModelId: string | null;
  onRerankModelChange: (rerankModelId: string | null) => void;
}

// info 重排序模型配置段落
const RerankSection = ({
  rerankModelId,
  onRerankModelChange,
}: RerankSectionProps) => {
  return (
    <Section>
      <SectionTitle>
        重排序模型
        <Tag color="purple" style={{ marginLeft: 8, fontSize: 10 }}>
          {rerankModelId ? '已配置' : '未配置'}
        </Tag>
      </SectionTitle>
      <SectionHint>
        重排序模型对搜索结果进行精排，提升相关性。可选。
        格式：<strong>providerKey/modelId</strong>，例如 cohere/rerank-english-v2.0
      </SectionHint>
      <Input
        value={rerankModelId || ''}
        onChange={(e) => onRerankModelChange(e.target.value || null)}
        placeholder="留空则跳过重排序"
      />
    </Section>
  );
};

export default RerankSection;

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

const SectionHint = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.5;
  margin: 0;
`;