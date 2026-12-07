import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';

/** 抽屉头部 */
export const DrawerHeader = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
`;

/** 抽屉标题 */
export const DrawerTitle = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.title};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  color: var(--dl-foreground);
`;

/** 抽屉摘要 */
export const DrawerSummary = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 抽屉内容 */
export const DrawerBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
`;

/** 抽屉操作区 */
export const DrawerActions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
`;

/** 子表容器 */
export const ChildTableRoot = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 子表头 */
export const ChildHeader = styled.div<{ $template: string }>`
  display: grid;
  grid-template-columns: ${(props) => props.$template};
  align-items: center;
  height: ${DownloaderTheme.tableHeaderHeight};
  border-bottom: 1px solid var(--dl-border);
  background: var(--dl-secondary);
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.micro};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 子表头单元格 */
export const ChildHeaderCell = styled.div<{ $numeric?: boolean }>`
  min-width: 0;
  padding: 0 10px;
  overflow: hidden;
  text-align: ${(props) => (props.$numeric ? 'right' : 'left')};
  white-space: nowrap;
`;

/** 子表滚动区 */
export const ChildRows = styled.div`
  flex: 1;
  min-height: 0;
  overflow: auto;
`;
