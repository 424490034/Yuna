import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 独立引导窗口根元素 */
export const WindowRoot = styled.div`
  width: 100vw;
  height: 100vh;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  background: var(--dl-background);
  color: var(--dl-foreground);
`;

/** 已有记录时的收尾提示 */
export const StatusText = styled.p`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  color: var(--dl-muted-foreground);
`;
