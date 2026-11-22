import styled, { css } from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';

/** 状态栏容器 */
export const StatusBarRoot = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex-wrap: wrap;
  padding: 6px 0 10px;
`;

/** 徽标基础样式 */
const badgeStyles = css`
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--dl-border);
  background: var(--dl-secondary);
  color: var(--dl-muted-foreground);
  font-family: inherit;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  font-variant-numeric: tabular-nums;
  white-space: nowrap;

  & > svg {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }
`;

/** 徽标基础容器 */
export const BadgeBase = styled.span`
  ${badgeStyles}
`;

/** 可交互徽标 */
export const BadgeButton = styled.button`
  ${badgeStyles}
  cursor: pointer;
  outline: none;

  &:hover {
    background: var(--dl-accent);
    color: var(--dl-foreground);
  }

  &:active {
    background: var(--dl-secondary);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 状态点 */
export const StatusDot = styled.span<{
  $tone: 'ok' | 'info' | 'warn' | 'error' | 'muted';
}>`
  width: 6px;
  height: 6px;
  flex-shrink: 0;
  border-radius: 999px;
  background: ${(props) => {
    switch (props.$tone) {
      case 'ok':
        return 'var(--dl-chart-1)';
      case 'info':
        return 'var(--dl-chart-2)';
      case 'warn':
        return 'var(--dl-muted-foreground)';
      case 'error':
        return 'var(--dl-destructive)';
      default:
        return 'var(--dl-border)';
    }
  }};
`;

/** 速度文本 */
export const SpeedText = styled.span`
  direction: ltr;
  font-variant-numeric: tabular-nums;
`;

/** 折叠触发器 */
export const SummaryTrigger = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--dl-border);
  background: var(--dl-secondary);
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  outline: none;

  &:hover {
    background: var(--dl-accent);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  & > svg {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }
`;

/** 折叠面板内容 */
export const PopoverContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 240px;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
`;

/** 折叠面板行 */
export const PopoverRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
`;

/** 折叠面板标签 */
export const PopoverLabel = styled.span`
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  white-space: nowrap;
`;

/** 未知文本 */
export const UnknownText = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 徽标组 */
export const BadgeGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
`;

/** 位于右侧的徽标组 */
export const BadgeGroupEnd = styled(BadgeGroup)`
  margin-left: auto;
  justify-content: flex-end;
`;

/** 折叠布局下的单行容器 */
export const CompactRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  ${BadgeBase} {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;

/** 徽标内可截断文本 */
export const TruncatedText = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 状态栏分栏 */
export const Divider = styled.span`
  width: 1px;
  height: 16px;
  flex-shrink: 0;
  background: color-mix(in srgb, var(--dl-border) 80%, transparent);
`;
