// info BlockErrorFallback 样式 — 块级错误回退虚线边框 + 错误提示 + 重试按钮
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';

/** 错误容器 — 虚线边框 + 居中布局 */
export const ErrorContainer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px;
  border: 1px dashed var(--error);
  border-radius: 8px;
  background: var(--background-secondary);
  margin: 8px 0;
`;

/** 错误图标 */
export const ErrorIcon = styled.div`
  font-size: 24px;
  color: var(--error);
`;

/** 错误消息文本 */
export const ErrorMessage = styled.div`
  color: var(--error);
  font-size: ${FontSize.Small};
  text-align: center;
  word-break: break-word;
`;

/** 重试按钮 */
export const RetryButton = styled.button`
  padding: 4px 12px;
  border-radius: 6px;
  border: 0.5px solid var(--border-color);
  background: var(--card);
  color: var(--text-primary);
  font-size: ${FontSize.Small};
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    border-color: var(--primary);
    color: var(--primary);
  }
`;