import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';

/** 限速档位菜单容器 */
export const SpeedLimitMenu = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 210px;
  padding: 6px;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
`;

/** 限速档位菜单标题 */
export const SpeedLimitMenuTitle = styled.span`
  padding: 4px 10px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 限速档位菜单项 */
export const SpeedLimitMenuItem = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: none;
  border-radius: 4px;
  background: ${(props) =>
    props.$active ? 'var(--dl-accent)' : 'transparent'};
  color: var(--dl-foreground);
  font-family: inherit;
  font-size: ${DownloaderTheme.fontSize.small};
  text-align: left;
  cursor: pointer;
  outline: none;

  &:hover:not(:disabled) {
    background: var(--dl-accent);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  &:disabled {
    color: var(--dl-muted-foreground);
    cursor: not-allowed;
    opacity: 0.7;
  }

  & > svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
  }
`;

/** 徽标当前档位文本 */
export const SpeedLimitModeText = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 当前档位标记 */
export const SpeedLimitCurrent = styled.span`
  margin-left: auto;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.micro};
  white-space: nowrap;
`;

/** 限速切换错误 */
export const SpeedLimitError = styled.span`
  padding: 2px 8px;
  color: var(--dl-destructive);
  font-size: ${DownloaderTheme.fontSize.tiny};
  word-break: break-word;
`;
