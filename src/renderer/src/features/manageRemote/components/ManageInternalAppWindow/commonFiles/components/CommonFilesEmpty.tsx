import { memo } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';

// info 常用文件空状态
export const CommonFilesEmpty = memo(function CommonFilesEmpty() {
  return (
    <EmptyWrap>
      <EmptyTitle>当前目录暂无文件</EmptyTitle>
      <EmptyDesc>切换目录或稍后重试</EmptyDesc>
    </EmptyWrap>
  );
});

// info 空状态外层容器
const EmptyWrap = styled.div`
  min-height: 260px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--theme-window-text-primary, rgba(0, 0, 0, 0.88));
`;

// info 空状态标题
const EmptyTitle = styled.div`
  font-size: ${FontSize.XLarge};
`;

// info 空状态描述
const EmptyDesc = styled.div`
  margin-top: 8px;
  color: var(--theme-window-text-secondary, rgba(0, 0, 0, 0.45));
  font-size: ${FontSize.Medium};
`;
