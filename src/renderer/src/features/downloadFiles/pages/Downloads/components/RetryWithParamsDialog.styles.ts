import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 对话框内容 */
export const DialogBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-foreground);
`;

/** 当前任务进度 */
export const ProgressText = styled.div`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 表单区域 */
export const FormArea = styled.div`
  .ant-form-item {
    margin-bottom: 0;
  }

  .ant-form-item-label > label {
    height: auto;
    font-size: ${DownloaderTheme.fontSize.small};
    color: var(--dl-muted-foreground);
  }
`;

/** 字段网格 */
export const FieldGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 12px;
`;

/** 单个字段 */
export const FieldItem = styled.div<{ $full?: boolean }>`
  min-width: 0;
  grid-column: ${(props) => (props.$full ? '1 / -1' : 'auto')};
`;

/** 错误提示 */
export const ErrorText = styled.div`
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--dl-destructive);
  background: color-mix(in srgb, var(--dl-destructive) 10%, transparent);
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-destructive);
`;

/** 底部操作区 */
export const Footer = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
`;
