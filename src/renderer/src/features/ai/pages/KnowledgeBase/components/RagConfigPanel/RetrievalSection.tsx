import React from 'react';
import styled from 'styled-components';
import { Slider, Select } from 'antd';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

// info 检索配置段落 Props
interface RetrievalSectionProps {
  documentCount: number;
  threshold: number;
  searchMode: string;
  hybridAlpha: number;
  rerankModelId: string | null;
  onDocumentCountChange: (value: number) => void;
  onThresholdChange: (value: number) => void;
  onSearchModeChange: (mode: string) => void;
  onHybridAlphaChange: (alpha: number) => void;
}

// info 检索配置段落
const RetrievalSection = ({
  documentCount,
  threshold,
  searchMode,
  hybridAlpha,
  rerankModelId,
  onDocumentCountChange,
  onThresholdChange,
  onSearchModeChange,
  onHybridAlphaChange,
}: RetrievalSectionProps) => {
  // info 相似度阈值只对向量搜索的余弦相似度有意义，混合/关键词模式的分数量纲不同
  const usesRelevanceThreshold = searchMode === 'vector';

  return (
    <Section>
      <SectionTitle>检索配置</SectionTitle>

      <FieldRow>
        <FieldLabel>搜索模式</FieldLabel>
        <Select
          value={searchMode}
          onChange={onSearchModeChange}
          style={{ width: 200 }}
          options={[
            { value: 'hybrid', label: '混合搜索（关键词 + 向量）' },
            { value: 'vector', label: '向量搜索' },
            { value: 'keyword', label: '关键词搜索' },
          ]}
        />
      </FieldRow>

      {searchMode === 'hybrid' && (
        <FieldRow>
          <FieldLabel>混合权重（hybridAlpha）</FieldLabel>
          <SliderRow>
            <Slider
              value={hybridAlpha}
              onChange={onHybridAlphaChange}
              min={0}
              max={1}
              step={0.1}
              style={{ flex: 1 }}
              marks={{ 0: '纯关键词', 0.5: '均衡', 1: '纯向量' }}
            />
            <SliderValue>{hybridAlpha.toFixed(1)}</SliderValue>
          </SliderRow>
        </FieldRow>
      )}

      <FieldRow>
        <FieldLabel>返回文档数</FieldLabel>
        <SliderRow>
          <Slider
            value={documentCount}
            onChange={onDocumentCountChange}
            min={1}
            max={50}
            step={1}
            style={{ flex: 1 }}
            marks={{ 1: '1', 10: '10', 25: '25', 50: '50' }}
          />
          <SliderValue>{documentCount}</SliderValue>
        </SliderRow>
      </FieldRow>

      {usesRelevanceThreshold && (
        <FieldRow>
          <FieldLabel>相似度阈值</FieldLabel>
          <SliderRow>
            <Slider
              value={threshold}
              onChange={onThresholdChange}
              min={0}
              max={1}
              step={0.1}
              style={{ flex: 1 }}
              marks={{ 0: '0.0', 0.5: '0.5', 1: '1.0' }}
            />
            <SliderValue>{threshold.toFixed(1)}</SliderValue>
          </SliderRow>
        </FieldRow>
      )}

      {!usesRelevanceThreshold && (
        <Hint>
          相似度阈值仅对「向量搜索」生效；当前模式由返回文档数控制召回
          {rerankModelId ? '，并已有精排模型参与排序' : '，未配置精排模型'}
        </Hint>
      )}
    </Section>
  );
};

export default RetrievalSection;

// info 样式定义
const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const SectionTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 600;
  color: ${Color.TextColor};
`;

const FieldRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

const FieldLabel = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  min-width: 100px;
  flex-shrink: 0;
`;

const SliderRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  max-width: 300px;
`;

const Hint = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  line-height: 1.5;
`;

const SliderValue = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextColor};
  min-width: 36px;
  text-align: right;
  font-variant-numeric: tabular-nums;
`;