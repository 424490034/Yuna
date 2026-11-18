import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 内容区 */
export const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 62vh;
  padding: 16px;
  overflow: auto;
`;

/** 分组 */
export const Section = styled.section`
  display: flex;
  flex-direction: column;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  overflow: hidden;
`;

/** 分组标题 */
export const SectionTitle = styled.h3`
  margin: 0;
  padding: 8px 12px;
  border-bottom: 1px solid var(--dl-border);
  background: var(--dl-muted);
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 行 */
export const Row = styled.div`
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 12px;
  padding: 7px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 50%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};

  &:last-child {
    border-bottom: none;
  }
`;

/** 标签 */
export const Label = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 值 */
export const Value = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
`;

/** 恢复操作区 */
export const ActionRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px;
`;

/** 恢复操作提示 */
export const ActionHint = styled.p`
  margin: 0;
  padding: 0 12px 12px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
`;

/** 底部 */
export const Footer = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--dl-border);
`;
