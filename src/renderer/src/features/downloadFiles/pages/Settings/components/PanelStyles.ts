import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 面板主体 */
export const PanelBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
`;

/** 面板分区 */
export const PanelSection = styled.section`
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

/** 分区标题 */
export const PanelTitle = styled.h3`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.4;
`;

/** 字段行 */
export const Row = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 240px;
  align-items: start;
  gap: 16px;
  padding: 8px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 50%, transparent);

  &:last-child {
    border-bottom: none;
  }
`;

/** 字段文本区 */
export const RowText = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 4px;
`;

/** 字段标签 */
export const RowLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1.5;
`;

/** 字段说明 */
export const RowHint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  line-height: 1.6;
`;

/** 控件列 */
export const ControlColumn = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
`;

/** 状态卡片 */
export const StatusCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 45%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
`;

/** 状态行 */
export const StatusLine = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  line-height: 1.5;
  color: var(--dl-foreground);

  & > span:last-child {
    color: var(--dl-muted-foreground);
    text-align: right;
    word-break: break-all;
  }
`;

/** 能力徽标 */
export const Badge = styled.span<{ $tone?: 'ok' | 'warn' | 'muted' }>`
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  border: 1px solid var(--dl-border);
  color: ${(props) =>
    props.$tone === 'warn'
      ? 'var(--dl-destructive)'
      : props.$tone === 'ok'
        ? 'var(--dl-foreground)'
        : 'var(--dl-muted-foreground)'};
  background: ${(props) =>
    props.$tone === 'warn'
      ? 'color-mix(in srgb, var(--dl-destructive) 12%, transparent)'
      : 'var(--dl-secondary)'};
`;

/** 徽标组 */
export const BadgeRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

/** 操作区 */
export const Actions = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

/** 分隔线 */
export const Divider = styled.hr`
  width: 100%;
  margin: 8px 0;
  border: none;
  border-top: 1px solid var(--dl-border);
`;
