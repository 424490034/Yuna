import React, { memo } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { DocumentType } from '../../types/document';

/**
 * TxtPage 组件属性
 */
interface TxtPageProps {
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
 * 纯文本编辑器页面（占位）
 * 后续实现 txt 文件的编辑器
 */
export const TxtPage = memo<TxtPageProps>(({ docType }) => (
  <PlaceholderWrapper>
    <PlaceholderText>{docType.toUpperCase()} 编辑器（待实现）</PlaceholderText>
  </PlaceholderWrapper>
));

TxtPage.displayName = 'TxtPage';
