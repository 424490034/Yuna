import React, { memo } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { DocumentType } from '../../types/document';

/**
 * WorkPage 组件属性
 */
interface WorkPageProps {
  /** 文档类型 */
  docType: DocumentType;
}

/**
 * 占位页面容器
 */
const PlaceholderWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  background-color: ${Color.White};
`;

/**
 * 占位提示文本
 */
const PlaceholderText = styled.span`
  font-size: ${FontSize.Medium};
  color: ${Color.TextGray};
`;

/**
 * Work 编辑器页面（预留）
 * 后续实现 work 格式的编辑器和解码器
 */
export const WorkPage = memo<WorkPageProps>(({ docType }) => (
  <PlaceholderWrapper>
    <PlaceholderText>{docType.toUpperCase()} 编辑器（预留）</PlaceholderText>
  </PlaceholderWrapper>
));

WorkPage.displayName = 'WorkPage';
