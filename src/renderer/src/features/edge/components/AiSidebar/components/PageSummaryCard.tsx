import React, { memo, useMemo } from 'react';
import styled, { keyframes } from 'styled-components';
import { CameraFilled } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type { CapturedPageContext } from '../types';

// info PageSummaryCard 组件 Props
export interface PageSummaryCardProps {
  // info 捕获的整页上下文数据
  pageContext: CapturedPageContext;
}

// info 卡片入场动画（淡入 + 上移 10px，300ms ease-out）
const fadeInUp = keyframes`
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
`;

// info 卡片容器（左边框蓝色强调，带入场动画）
const CardWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px;
  border-radius: 8px;
  background: ${Color.CardBg};
  border: 1px solid ${Color.BorderColor};
  border-left: 3px solid ${Color.Primary};
  max-width: 100%;
  margin: 8px 0;
  animation: ${fadeInUp} 300ms ease-out;
`;

// info 卡片标题（最多 2 行截断）
const CardTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.4;
`;

// info 卡片 URL（小字灰色，单行截断）
const CardUrl = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 卡片正文预览（最多 3 行）
const CardPreview = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextPrimary};
  background: ${Color.BackgroundSecondary};
  padding: 8px 12px;
  border-radius: 4px;
  max-height: 80px;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  line-height: 1.5;
`;

// info 卡片元信息行（资源统计 + 截取时间）
const CardMeta = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  flex-wrap: wrap;
  gap: 8px;
`;

// info 截图指示器（图标 + 文字）
const ScreenshotIndicator = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  background: ${Color.PrimaryLight};
  color: ${Color.Primary};
  border-radius: 4px;
  font-size: ${FontSize.Small};
  align-self: flex-start;
`;

// info 整页摘要卡片组件（F8）
// info 在聊天区显示已分析的整页上下文摘要
function PageSummaryCardImpl(props: PageSummaryCardProps) {
  const { pageContext } = props;

  // info 正文预览（前 200 字符）
  const previewText = useMemo(() => {
    if (!pageContext.mainText) {
      return '页面无可用文本内容';
    }
    return pageContext.mainText.length > 200
      ? `${pageContext.mainText.slice(0, 200)}...`
      : pageContext.mainText;
  }, [pageContext.mainText]);

  // info 资源统计文本
  const statsText = useMemo(() => {
    const imgCount = pageContext.resources.images.length;
    const linkCount = pageContext.resources.links.length;
    const formCount = pageContext.outline.forms.length;
    return `${imgCount} 张图片 · ${linkCount} 个链接 · ${formCount} 个表单`;
  }, [
    pageContext.resources.images.length,
    pageContext.resources.links.length,
    pageContext.outline.forms.length,
  ]);

  return (
    <CardWrapper>
      <CardTitle>{pageContext.meta.title || '未命名页面'}</CardTitle>
      <CardUrl>{pageContext.meta.url}</CardUrl>
      <CardPreview>{previewText}</CardPreview>
      <CardMeta>
        <span>{statsText}</span>
      </CardMeta>
      {pageContext.screenshot ? (
        <ScreenshotIndicator>
          <CameraFilled />
          <span>截图已附加</span>
        </ScreenshotIndicator>
      ) : null}
    </CardWrapper>
  );
}

// info 整页摘要卡片组件
export const PageSummaryCard = memo(PageSummaryCardImpl);
