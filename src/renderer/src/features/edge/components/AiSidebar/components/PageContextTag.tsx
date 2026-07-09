import React, { memo, useCallback } from 'react';
import styled, { keyframes } from 'styled-components';
import { CloseOutlined, FileTextOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type { CapturedPageContext } from '../types';

// info PageContextTag 组件 Props
export interface PageContextTagProps {
  // info 整页上下文数据
  pageContext: CapturedPageContext;
  // info 清除整页上下文回调
  onClear: () => void;
}

// info 标签淡入动画（200ms ease-out）
const tagFadeIn = keyframes`
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
`;

// info 整页上下文标签（蓝色背景，带淡入动画）
const PageTag = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  background: ${Color.Primary};
  color: ${Color.TextOnPrimary};
  border-radius: 4px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  margin-bottom: 8px;
  cursor: default;
  transition: filter 0.2s;
  max-width: 100%;
  animation: ${tagFadeIn} 200ms ease-out;

  &:hover {
    filter: brightness(0.85);
  }
`;

// info 标签文本（截断）
const TagText = styled.span`
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 200px;
`;

// info 关闭按钮
const TagCloseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border: none;
  background: transparent;
  color: ${Color.TextOnPrimary};
  cursor: pointer;
  border-radius: 50%;
  font-size: ${FontSize.Small};
  line-height: 1;
  padding: 0;
  transition: background 0.2s;

  &:hover {
    background: rgba(255, 255, 255, 0.2);
  }
`;

// info 整页上下文标签组件（F8）
// info 在输入框上方显示，与元素选择标签互斥
function PageContextTagImpl(props: PageContextTagProps) {
  const { pageContext, onClear } = props;

  // info 清除整页上下文
  const handleClear = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onClear();
    },
    [onClear],
  );

  return (
    <PageTag>
      <FileTextOutlined />
      <TagText title={pageContext.meta.title || pageContext.meta.url}>
        整页上下文
      </TagText>
      <TagCloseButton
        onClick={handleClear}
        type="button"
        aria-label="清除整页上下文"
      >
        <CloseOutlined />
      </TagCloseButton>
    </PageTag>
  );
}

// info 整页上下文标签组件
export const PageContextTag = memo(PageContextTagImpl);
