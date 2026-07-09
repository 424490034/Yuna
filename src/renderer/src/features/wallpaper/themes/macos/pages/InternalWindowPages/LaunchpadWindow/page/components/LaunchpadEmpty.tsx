import styled from 'styled-components';
import { FontSize } from '../../../../../../../../../styles/FontSize';

export const LaunchpadEmpty = () => {
  return (
    <EmptyWrap>
      <EmptyTitle>未找到匹配的应用</EmptyTitle>
      <EmptyDesc>请尝试其他关键词</EmptyDesc>
    </EmptyWrap>
  );
};

const EmptyWrap = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 260px;
  color: var(--theme-window-text-primary);
`;

const EmptyTitle = styled.div`
  font-size: ${FontSize.XLarge};
`;

const EmptyDesc = styled.div`
  margin-top: 8px;
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Medium};
`;
