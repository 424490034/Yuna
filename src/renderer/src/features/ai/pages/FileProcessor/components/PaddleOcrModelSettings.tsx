/**
 * PaddleOCR 模型选择组件
 * 允许用户选择 OCR 识别模型和文档解析模型
 */
import React from 'react';
import { Select, Typography } from 'antd';
import styled from 'styled-components';

const { Text } = Typography;

const Section = styled.div`
  margin-bottom: 16px;
`;

const Label = styled(Text)`
  display: block;
  margin-bottom: 6px;
  font-weight: 500;
`;

const StyledSelect = styled(Select)`
  width: 100%;
`;

const DeploymentLink = styled.a`
  display: block;
  margin-top: 8px;
  font-size: 12px;
  color: #1677ff;
`;

// OCR 模型选项
const OCR_MODEL_OPTIONS = [
  { label: 'PP-OCRv6 (推荐)', value: 'PP-OCRv6' },
  { label: 'PP-OCRv5', value: 'PP-OCRv5' },
];

// 文档模型选项
const DOCUMENT_MODEL_OPTIONS = [
  { label: 'PaddleOCR-VL-1.5', value: 'PaddleOCR-VL-1.5' },
  { label: 'PaddleOCR-VL-1.6', value: 'PaddleOCR-VL-1.6' },
  { label: 'PaddleOCR-VL', value: 'PaddleOCR-VL' },
  { label: 'PP-StructureV3', value: 'PP-StructureV3' },
];

interface PaddleOcrModelSettingsProps {
  /** 当前 OCR 模型 ID */
  ocrModelId?: string;
  /** 当前文档模型 ID */
  documentModelId?: string;
  /** OCR 模型变更回调 */
  onOcrModelChange: (value: string) => void;
  /** 文档模型变更回调 */
  onDocumentModelChange: (value: string) => void;
}

const PaddleOcrModelSettings: React.FC<PaddleOcrModelSettingsProps> = ({
  ocrModelId,
  documentModelId,
  onOcrModelChange,
  onDocumentModelChange,
}) => {
  /** 处理 OCR 模型变更 */
  const handleOcrChange = (value: unknown) => {
    if (typeof value === 'string') {
      onOcrModelChange(value);
    }
  };

  /** 处理文档模型变更 */
  const handleDocumentChange = (value: unknown) => {
    if (typeof value === 'string') {
      onDocumentModelChange(value);
    }
  };

  return (
    <div>
      <Section>
        <Label>OCR 识别模型</Label>
        <StyledSelect
          value={ocrModelId || 'PP-OCRv6'}
          onChange={handleOcrChange}
          options={OCR_MODEL_OPTIONS}
          placeholder="选择 OCR 识别模型"
        />
        <Text type="secondary" style={{ fontSize: 12, marginTop: 4, display: 'block' }}>
          用于图片中文字的识别
        </Text>
      </Section>

      <Section>
        <Label>文档解析模型</Label>
        <StyledSelect
          value={documentModelId || 'PaddleOCR-VL'}
          onChange={handleDocumentChange}
          options={DOCUMENT_MODEL_OPTIONS}
          placeholder="选择文档解析模型"
        />
        <Text type="secondary" style={{ fontSize: 12, marginTop: 4, display: 'block' }}>
          用于 PDF 等文档的版面分析和文字提取
        </Text>
      </Section>

      <DeploymentLink
        href="https://github.com/PaddlePaddle/PaddleOCR"
        target="_blank"
        rel="noopener noreferrer"
      >
        查看 PaddleOCR 部署文档 →
      </DeploymentLink>
    </div>
  );
};

export default PaddleOcrModelSettings;