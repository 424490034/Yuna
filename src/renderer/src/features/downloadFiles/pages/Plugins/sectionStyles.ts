import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 分区 */
export const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px 22px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 55%, transparent);

  &:last-child {
    border-bottom: none;
  }
`;

/** 分区标题 */
export const SectionTitle = styled.h3`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.4;
`;

/** 分区说明 */
export const SectionHint = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.7;
  color: var(--dl-muted-foreground);
`;

/** 徽标组 */
export const BadgeRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

/** 徽标 */
export const Badge = styled.span<{ $tone?: 'ok' | 'warn' | 'muted' }>`
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border: 1px solid var(--dl-border);
  border-radius: 999px;
  font-size: ${DownloaderTheme.fontSize.tiny};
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

/** 配置行 */
export const ConfigRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(180px, 260px);
  align-items: start;
  gap: 16px;
  padding: 8px 0;

  @media (max-width: 720px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

/** 配置文本区 */
export const ConfigText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 配置标签 */
export const ConfigLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1.5;
`;

/** 配置说明 */
export const ConfigHint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  line-height: 1.6;
`;

/** 配置控件区域 */
export const ConfigControl = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
`;

/** 操作区 */
export const Actions = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

/** 提示条 */
export const Notice = styled.div`
  padding: 12px 14px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 45%, transparent);
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.7;
  color: var(--dl-muted-foreground);
`;

/** 日志列表 */
export const LogList = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 260px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  overflow: auto;
`;

/** 日志行 */
export const LogRow = styled.div`
  display: grid;
  grid-template-columns: 132px 44px minmax(0, 1fr);
  gap: 12px;
  min-height: 34px;
  padding: 9px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 45%, transparent);
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;

  &:last-child {
    border-bottom: none;
  }

  @media (max-width: 720px) {
    grid-template-columns: 1fr;
    gap: 2px;
  }
`;

/** 日志时间 */
export const LogTime = styled.span`
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 日志级别 */
export const LogLevel = styled.span<{ $level: 'info' | 'warn' | 'error' }>`
  font-weight: ${DownloaderTheme.fontWeight.medium};
  color: ${(props) =>
    props.$level === 'error'
      ? 'var(--dl-destructive)'
      : props.$level === 'warn'
        ? 'var(--dl-foreground)'
        : 'var(--dl-muted-foreground)'};
`;

/** 日志内容 */
export const LogMessage = styled.span`
  min-width: 0;
  color: var(--dl-foreground);
  overflow-wrap: anywhere;
`;

/** 操作按钮行 */
export const ActionRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

/** 空状态文本 */
export const EmptyText = styled.p`
  margin: 0;
  padding: 16px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 权限行 */
export const PermissionRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--dl-border) 65%, transparent);
  border-radius: 8px;

  @media (max-width: 720px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

/** 权限文本块 */
export const PermissionText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 权限名称 */
export const PermissionLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1.5;
`;

/** 权限说明 */
export const PermissionHint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;
