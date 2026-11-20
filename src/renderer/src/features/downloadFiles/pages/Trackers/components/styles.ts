import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 面板根 */
export const Panel = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 16px;
  padding-bottom: 20px;
`;

/** 头部行 */
export const PanelHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  flex-shrink: 0;
`;

/** 头部文本块 */
export const HeaderText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
`;

/** 标题 */
export const HeaderTitle = styled.span`
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1.4;
`;

/** 描述 */
export const HeaderDesc = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 列表容器 */
export const List = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
`;

/** 列表行 */
export const Row = styled.div<{ $columns: string }>`
  display: grid;
  grid-template-columns: ${(props) => props.$columns};
  align-items: center;
  gap: 14px;
  min-height: 44px;
  padding: 8px 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 60%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;

  &:last-child {
    border-bottom: none;
  }
`;

/** 表头行 */
export const HeaderRow = styled(Row)`
  position: sticky;
  top: 0;
  z-index: 1;
  min-height: 38px;
  background: var(--dl-background);
  font-size: ${DownloaderTheme.fontSize.tiny};
  text-transform: uppercase;
  color: var(--dl-muted-foreground);
`;

/** URL 文本 */
export const UrlText = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 次要文本 */
export const MutedText = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
`;

/** 数值靠右展示 */
export const EndText = styled.span`
  text-align: end;
  font-variant-numeric: tabular-nums;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
`;

/** 健康圆点 */
export const HealthDot = styled.span<{ $status: string }>`
  display: inline-block;
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  border-radius: 50%;
  background: ${(props) => {
    switch (props.$status) {
      case 'healthy':
        return '#22c55e';
      case 'slow':
        return '#f59e0b';
      case 'unreachable':
        return '#ef4444';
      default:
        return 'var(--dl-muted-foreground)';
    }
  }};
`;

/** 健康状态单元 */
export const HealthCell = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
`;

export * from './detailStyles';
