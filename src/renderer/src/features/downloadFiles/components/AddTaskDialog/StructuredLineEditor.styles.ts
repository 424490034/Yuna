import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 编辑器容器 */
export const StructuredRoot = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

/** 单行容器 */
export const StructuredRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 34px;
  align-items: start;
  gap: 8px;
`;

/** 删除行按钮 */
export const StructuredRemoveButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: transparent;
  color: var(--dl-destructive);
  cursor: pointer;

  &:hover:not(:disabled) {
    background: color-mix(in srgb, var(--dl-destructive) 10%, transparent);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/** 新增行按钮 */
export const StructuredAddButton = styled.button`
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 8px;
  padding: 6px 10px;
  border: 1px dashed var(--dl-border);
  border-radius: 8px;
  background: transparent;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: var(--dl-focus-ring);
    color: var(--dl-foreground);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/** 行内错误提示 */
export const StructuredErrorText = styled.span`
  grid-column: 1 / -1;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-destructive);
`;

/** 空状态提示 */
export const StructuredEmptyHint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;
