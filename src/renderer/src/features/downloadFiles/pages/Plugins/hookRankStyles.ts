import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 钩子排序说明 */
export const HookRankIntro = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 钩子选择字段行 */
export const HookRankField = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 12px 0;
`;

/** 钩子选择标签 */
export const HookRankLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 钩子排序工具栏 */
export const HookRankToolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 8px;
`;

/** 钩子排序提示 */
export const HookRankHint = styled.p`
  margin: 0;
  flex: 1 1 220px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 钩子排序状态文本 */
export const HookRankStatus = styled.p<{ $error?: boolean }>`
  margin: 0 0 8px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: ${(props) =>
    props.$error ? 'var(--dl-destructive)' : 'var(--dl-muted-foreground)'};
  overflow-wrap: anywhere;
`;

/** 钩子插件列表 */
export const HookRankList = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 320px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  overflow: auto;
`;

/** 钩子插件行 */
export const HookRankRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid
    color-mix(in srgb, var(--dl-border) 55%, transparent);

  &:last-child {
    border-bottom: none;
  }
`;

/** 钩子插件文本区 */
export const HookRankText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

/** 钩子插件名称 */
export const HookRankName = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 钩子插件元信息 */
export const HookRankMeta = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 钩子排序徽标占位 */
export const HookRankBadgeSlot = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 0;
`;

/** 钩子插件操作区 */
export const HookRankActions = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;
