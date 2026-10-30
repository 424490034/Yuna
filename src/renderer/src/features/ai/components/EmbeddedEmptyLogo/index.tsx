// info EmbeddedEmptyLogo — 抽屉空态占位：仅居中单个品牌 logo，无背景色与文案
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';

// info 空态容器：撑满可用空间并居中 logo
const LogoStage = styled.div`
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  min-height: 0;
`;

// info 品牌 logo（纯字符标记，无背景、无边框）
const LogoMark = styled.span`
  color: ${Color.TextGray};
  font-size: ${FontSize.XXXLarge};
  line-height: 1;
  user-select: none;
`;

// info 抽屉空态单 logo
export const EmbeddedEmptyLogo: React.FC = () => (
  <LogoStage data-testid="embedded-empty-logo">
    <LogoMark aria-hidden>✦</LogoMark>
  </LogoStage>
);
