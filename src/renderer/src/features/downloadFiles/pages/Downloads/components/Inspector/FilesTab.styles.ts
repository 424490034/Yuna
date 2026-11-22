import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';

/** 文件列表 */
export const List = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 表头 */
export const Header = styled.div`
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 80px 120px 84px;
  align-items: center;
  gap: 10px;
  height: 36px;
  padding: 0 12px;
  border-bottom: 1px solid var(--dl-border);
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 行 */
export const Row = styled.div`
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 80px 120px 84px;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 0 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 50%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;

  &:last-child {
    border-bottom: none;
  }
`;

/** 文件名 */
export const FileName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 数值 */
export const Numeric = styled.span`
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--dl-muted-foreground);
`;

/** 筛选栏 */
export const FilterBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 10px;
`;

/** 筛选操作 */
export const FilterActions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 只读提示 */
export const ReadOnlyHint = styled.div`
  padding: 10px 12px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 能力提示 */
export const CapabilityHint = styled.div`
  padding: 10px 12px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 空态 */
export const Empty = styled.div`
  padding: 20px;
  text-align: center;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 增量加载栏 */
export const LoadMoreBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 底部操作 */
export const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
`;

/** 统计文本 */
export const Summary = styled.span`
  margin-right: auto;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 文件状态徽标 */
export const StatusBadge = styled.span<{
  $tone: 'skipped' | 'completed' | 'downloading';
}>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: ${DownloaderTheme.fontSize.micro};
  white-space: nowrap;
  color: ${(props) =>
    props.$tone === 'completed'
      ? 'var(--dl-accent-strong)'
      : 'var(--dl-muted-foreground)'};
  background: ${(props) =>
    props.$tone === 'completed'
      ? 'color-mix(in srgb, var(--dl-accent-strong) 12%, transparent)'
      : 'color-mix(in srgb, var(--dl-muted-foreground) 12%, transparent)'};
`;
