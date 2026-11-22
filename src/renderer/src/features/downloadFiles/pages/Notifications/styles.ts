import styled from 'styled-components';
import { Alert } from '../../components/ui/Feedback';
import { DownloaderTheme } from '../../styles/tokens';

/** 通知列表 */
export const ListRoot = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  padding-bottom: 10px;

  &:empty {
    border: none;
  }
`;

/** 通知行 */
export const RowRoot = styled.div<{ $unread: boolean }>`
  display: grid;
  grid-template-columns: 8px 20px minmax(0, 1fr) auto 32px;
  align-items: start;
  gap: 12px;
  min-height: 76px;
  padding: 14px 12px 14px 16px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 55%, transparent);
  background: ${(props) =>
    props.$unread
      ? 'color-mix(in srgb, var(--dl-muted) 20%, transparent)'
      : 'transparent'};

  &:hover {
    background: color-mix(in srgb, var(--dl-muted) 60%, transparent);
  }

  &:last-child {
    border-bottom: none;
  }
`;

/** 未读点 */
export const UnreadDot = styled.span<{ $visible: boolean }>`
  width: 6px;
  height: 6px;
  margin-top: 7px;
  border-radius: 50%;
  background: ${(props) =>
    props.$visible ? 'var(--dl-accent-strong)' : 'transparent'};
`;

/** 通知图标容器 */
export const IconWrap = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 24px;

  & > svg {
    width: 18px;
    height: 18px;
  }
`;

/** 通知内容区 */
export const RowContent = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 6px;
`;

/** 通知标题 */
export const RowTitle = styled.button<{ $unread: boolean }>`
  padding: 0;
  border: none;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${(props) =>
    props.$unread
      ? DownloaderTheme.fontWeight.semibold
      : DownloaderTheme.fontWeight.regular};
  text-align: left;
  cursor: pointer;
  line-height: 1.4;
  overflow-wrap: anywhere;
`;

/** 通知正文 */
export const RowBody = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

/** 通知元信息 */
export const RowMeta = styled.span`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
`;

/** 通知时间 */
export const RowTime = styled.time`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
`;

/** 任务缺失提示 */
export const MissingBadge = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-destructive);
  white-space: nowrap;
`;

/** 删除按钮 */
export const RemoveButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;
  opacity: 0;

  ${RowRoot}:hover & {
    opacity: 1;
  }

  &:hover {
    background: var(--dl-accent);
    color: var(--dl-destructive);
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/** 页面底部 */
export const FooterBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 错误横幅容器 */
export const ErrorBanner = styled.div`
  margin-bottom: 8px;
`;

/** 全页错误态容器 */
export const ErrorState = styled.div`
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-height: 0;
  padding: 24px;
`;

/** 全页错误卡片 */
export const ErrorCard = styled(Alert)`
  width: 100%;
  max-width: 520px;
`;

/** 错误文案 */
export const ErrorText = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  gap: 2px;
`;

/** 错误标题 */
export const ErrorTitle = styled.span`
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 错误详情 */
export const ErrorDetail = styled.span`
  color: var(--dl-muted-foreground);
  overflow-wrap: anywhere;
`;

/** 错误操作 */
export const ErrorAction = styled.div`
  display: flex;
  flex-shrink: 0;
  align-items: center;
`;
