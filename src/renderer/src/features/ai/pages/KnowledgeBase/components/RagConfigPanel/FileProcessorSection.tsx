// info 文件处理器配置段落 — 让用户为知识库选择不同的文件解析引擎
// info 支持 PDF、DOCX、HTML、XLSX、CSV、TXT、JSON 等格式的解析引擎选择

import React from 'react';
import styled from 'styled-components';
import { Select } from 'antd';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

// info 文件处理器选项
export const FILE_PROCESSOR_OPTIONS = [
  { value: 'auto', label: '自动检测（根据文件扩展名自动选择）' },
  { value: 'pdf', label: 'PDF 解析引擎' },
  { value: 'docx', label: 'DOCX 解析引擎' },
  { value: 'xlsx', label: 'XLSX 解析引擎' },
  { value: 'csv', label: 'CSV 解析引擎' },
  { value: 'text', label: '文本解析引擎（TXT / MD 等）' },
  { value: 'html', label: 'HTML 解析引擎' },
  { value: 'json', label: 'JSON 解析引擎' },
];

// info 文件处理器 ID 中文映射
export const FILE_PROCESSOR_LABEL_MAP: Record<string, string> = {
  auto: '自动检测',
  pdf: 'PDF 解析引擎',
  docx: 'DOCX 解析引擎',
  xlsx: 'XLSX 解析引擎',
  csv: 'CSV 解析引擎',
  text: '文本解析引擎',
  html: 'HTML 解析引擎',
  json: 'JSON 解析引擎',
};

// info 文件处理器配置段落 Props
interface FileProcessorSectionProps {
  fileProcessorId: string;
  onFileProcessorIdChange: (value: string) => void;
}

// info 文件处理器配置段落
const FileProcessorSection = ({
  fileProcessorId,
  onFileProcessorIdChange,
}: FileProcessorSectionProps) => {
  return (
    <Section>
      <SectionTitle>文件解析引擎</SectionTitle>
      <FieldRow>
        <FieldLabel>解析引擎</FieldLabel>
        <Select
          value={fileProcessorId}
          onChange={onFileProcessorIdChange}
          style={{ width: 320 }}
          options={FILE_PROCESSOR_OPTIONS}
          placeholder="选择文件解析引擎"
        />
      </FieldRow>
      <Description>
        选择用于解析知识库文件（PDF、DOCX、HTML 等）的解析引擎。&ldquo;自动检测&rdquo;将根据文件扩展名自动选择最合适的解析引擎。
      </Description>
    </Section>
  );
};

export default FileProcessorSection;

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

const Description = styled.p`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  margin: 0;
  line-height: 1.5;
`;