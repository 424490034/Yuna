import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';

/** 状态色调 */
export type TileTone = 'ok' | 'warn' | 'bad' | 'idle';

/** 状态点 */
export const Dot = styled.span<{ $tone: TileTone }>`
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
  background: ${(props) => {
    switch (props.$tone) {
      case 'ok':
        return 'hsl(var(--dl-chart-1))';
      case 'warn':
        return 'hsl(var(--dl-chart-2))';
      case 'bad':
        return 'var(--dl-destructive)';
      default:
        return 'color-mix(in srgb, var(--dl-muted-foreground) 40%, transparent)';
    }
  }};
`;

/** 内容行 */
export const Row = styled.div<{ $compact?: boolean }>`
  display: flex;
  align-items: ${(props) => (props.$compact ? 'center' : 'flex-end')};
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  margin-top: auto;
  padding-top: ${(props) => (props.$compact ? '6px' : '8px')};
`;

/** 指标组 */
export const Metrics = styled.div<{ $columns?: number; $compact?: boolean }>`
  display: grid;
  grid-template-columns: repeat(
    ${(props) => props.$columns ?? 3},
    minmax(0, 1fr)
  );
  gap: ${(props) => (props.$compact ? '6px' : '8px')};
  min-width: 0;
  margin-top: auto;
  padding-top: ${(props) => (props.$compact ? '8px' : '12px')};
`;

/** 单个指标 */
export const Metric = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
`;

/** 指标值 */
export const MetricValue = styled.span<{ $compact?: boolean }>`
  min-width: 0;
  max-width: 100%;
  font-size: ${(props) =>
    props.$compact
      ? DownloaderTheme.fontSize.small
      : DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 图标按钮 */
export const IconButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;

  &:hover {
    background: var(--dl-accent);
    color: var(--dl-foreground);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/** 模式按钮组 */
export const Modes = styled.div<{ $compact?: boolean; $columns?: number }>`
  display: grid;
  grid-template-columns: repeat(
    ${(props) => props.$columns ?? 2},
    minmax(0, 1fr)
  );
  gap: ${(props) => (props.$compact ? '6px' : '8px')};
  min-width: 0;
  margin-top: auto;
  padding-top: ${(props) => (props.$compact ? '8px' : '12px')};
`;

/** 文本链接按钮 */
export const LinkButton = styled.button`
  flex-shrink: 0;
  border: none;
  background: transparent;
  color: var(--dl-focus-ring);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

/** 模式按钮 */
export const ModeButton = styled.button<{
  $active: boolean;
  $compact?: boolean;
}>`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  height: ${(props) => (props.$compact ? '42px' : '52px')};
  padding: 0 4px;
  border: 1px solid
    ${(props) => (props.$active ? 'var(--dl-primary)' : 'var(--dl-border)')};
  border-radius: 8px;
  background: ${(props) =>
    props.$active
      ? 'color-mix(in srgb, var(--dl-primary) 8%, transparent)'
      : 'transparent'};
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;

  &:disabled {
    opacity: 0.6;
    cursor: progress;
  }

  & > svg {
    width: ${(props) => (props.$compact ? '15px' : '18px')};
    height: ${(props) => (props.$compact ? '15px' : '18px')};
  }
`;

/** 磁贴内小标题 */
export const SectionLabel = styled.span`
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.micro};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--dl-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
