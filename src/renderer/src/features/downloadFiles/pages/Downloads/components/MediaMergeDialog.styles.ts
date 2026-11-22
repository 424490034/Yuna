import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 弹窗内容容器 */
export const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

/** 双列表格 */
export const Columns = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;

  @media (max-width: 520px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

/** 区块 */
export const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
`;

/** 区块标题 */
export const SectionTitle = styled.div`
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  color: var(--dl-foreground);
`;

/** 分片列表 */
export const SegmentList = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 220px;
  overflow-y: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  background: var(--dl-background);
`;

/** 分片行 */
export const SegmentRow = styled.label`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--dl-border);

  &:last-child {
    border-bottom: none;
  }
`;

/** 分片名称 */
export const SegmentName = styled.span`
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-foreground);
`;

/** 分片大小 */
export const SegmentSize = styled.span`
  flex-shrink: 0;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 顺序行 */
export const OrderRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--dl-border);

  &:last-child {
    border-bottom: none;
  }
`;

/** 序号 */
export const OrderIndex = styled.span`
  flex-shrink: 0;
  width: 18px;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 顺序操作 */
export const OrderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

/** 空提示 */
export const EmptyText = styled.div`
  padding: 16px 10px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  text-align: center;
`;

/** 字段说明 */
export const Hint = styled.div`
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
`;

/** 错误文本 */
export const ErrorText = styled.div`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-destructive);
`;
