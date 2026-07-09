import styled from 'styled-components';
import { FontSize } from '../../../../../../../../../styles/FontSize';

// info 常用文件空状态
export const CommonFilesEmpty = () => {
  return (
    <EmptyWrap>
      <EmptyTitle>当前目录暂无文件</EmptyTitle>
      <EmptyDesc>可以拖入文件到当前目录</EmptyDesc>
    </EmptyWrap>
  );
};

const EmptyWrap = styled.div`
  min-height: 260px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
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
