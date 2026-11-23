import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 对话框内容容器 */
export const DialogBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-foreground);
`;

/** 任务摘要 */
export const TaskSummary = styled.div`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 删除文件选项 */
export const OptionRow = styled.label`
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
`;

/** 选项文本 */
export const OptionText = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-foreground);
`;

/** 空间估算行 */
export const EstimateRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  background: var(--dl-secondary);
`;

/** 估算标签 */
export const EstimateLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 估算数值 */
export const EstimateValue = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  font-variant-numeric: tabular-nums;
`;

/** 操作说明 */
export const Hint = styled.p<{ $danger?: boolean }>`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: ${(props) =>
    props.$danger ? 'var(--dl-destructive)' : 'var(--dl-muted-foreground)'};
`;
