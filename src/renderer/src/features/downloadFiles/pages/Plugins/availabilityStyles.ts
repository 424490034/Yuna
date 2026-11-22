import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 可用性提示 */
export const AvailabilityNotice = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 45%, transparent);
`;

/** 提示头部 */
export const AvailabilityHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

/** 提示标题 */
export const AvailabilityTitle = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 提示数量 */
export const AvailabilityCount = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 提示行 */
export const AvailabilityRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid color-mix(in srgb, var(--dl-border) 55%, transparent);
`;

/** 插件名称 */
export const AvailabilityName = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  overflow-wrap: anywhere;
`;

/** 插件标识 */
export const AvailabilityId = styled.code`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  overflow-wrap: anywhere;
`;

/** 失败原因 */
export const AvailabilityError = styled.span`
  flex: 1 1 200px;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-destructive);
  overflow-wrap: anywhere;
`;
