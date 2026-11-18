import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';
import { Alert } from '../../components/ui/Feedback';

/** 错误横幅容器 */
export const ErrorBanner = styled.div`
  margin-bottom: 8px;
`;

/** 全页错误态容器 */
export const ErrorState = styled.div`
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-height: 0;
  padding: 24px;
`;

/** 全页错误卡片 */
export const ErrorCard = styled(Alert)`
  width: 100%;
  max-width: 520px;
`;

/** 错误文案 */
export const ErrorText = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  gap: 2px;
`;

/** 错误标题 */
export const ErrorTitle = styled.span`
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 错误详情 */
export const ErrorDetail = styled.span`
  color: var(--dl-muted-foreground);
  overflow-wrap: anywhere;
`;

/** 错误操作 */
export const ErrorAction = styled.div`
  display: flex;
  flex-shrink: 0;
  align-items: center;
`;
