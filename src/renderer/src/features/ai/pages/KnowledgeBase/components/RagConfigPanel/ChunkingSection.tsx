import React from 'react';
import styled from 'styled-components';
import { InputNumber, Select, Input } from 'antd';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

// info 分块配置段落 Props
interface ChunkingSectionProps {
  chunkStrategy: string;
  chunkSeparator: string;
  chunkSize: number;
  chunkOverlap: number;
  onChunkStrategyChange: (strategy: string) => void;
  onChunkSeparatorChange: (separator: string) => void;
  onChunkSizeChange: (size: number) => void;
  onChunkOverlapChange: (overlap: number) => void;
}

// info 分块配置段落
const ChunkingSection = ({
  chunkStrategy,
  chunkSeparator,
  chunkSize,
  chunkOverlap,
  onChunkStrategyChange,
  onChunkSeparatorChange,
  onChunkSizeChange,
  onChunkOverlapChange,
}: ChunkingSectionProps) => {
  const isDelimiter = chunkStrategy === 'delimiter';

  return (
    <Section>
      <SectionTitle>分块配置</SectionTitle>

      <FieldRow>
        <FieldLabel>分块策略</FieldLabel>
        <Select
          value={chunkStrategy}
          onChange={onChunkStrategyChange}
          style={{ width: 200 }}
          options={[
            { value: 'structured', label: '结构感知（按 Markdown 标题分割）' },
            { value: 'delimiter', label: '分隔符分割' },
          ]}
        />
      </FieldRow>

      {isDelimiter && (
        <FieldRow>
          <FieldLabel>分隔符</FieldLabel>
          <Input
            value={chunkSeparator}
            onChange={(e) => onChunkSeparatorChange(e.target.value)}
            placeholder="例如：\n\n"
            style={{ width: 200 }}
          />
        </FieldRow>
      )}

      <FieldRow>
        <FieldLabel>分块大小（tokens）</FieldLabel>
        <InputNumber
          value={chunkSize}
          onChange={(val) => onChunkSizeChange(val || 1024)}
          min={128}
          max={8192}
          step={128}
          style={{ width: 200 }}
          placeholder="默认 1024"
        />
      </FieldRow>

      <FieldRow>
        <FieldLabel>分块重叠（tokens）</FieldLabel>
        <InputNumber
          value={chunkOverlap}
          onChange={(val) => onChunkOverlapChange(val || 200)}
          min={0}
          max={2048}
          step={64}
          style={{ width: 200 }}
          placeholder="默认 200"
        />
      </FieldRow>
    </Section>
  );
};

export default ChunkingSection;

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