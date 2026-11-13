import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 页面工具栏 */
export const PageToolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding-bottom: 12px;
`;

/** 页面布局 */
export const PageLayout = styled.div`
  display: grid;
  grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
  gap: 16px;
  flex: 1;
  min-height: 0;
  padding-bottom: 16px;

  @media (max-width: 900px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

/** 列表面板 */
export const ListPanel = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--dl-border);
  border-radius: 10px;
  background: var(--dl-card);
  overflow: hidden;
`;

/** 列表头部 */
export const ListHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px;
  border-bottom: 1px solid var(--dl-border);
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 列表滚动区 */
export const ListScroll = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: auto;
`;

/** 列表行 */
export const ListRow = styled.div<{ $active: boolean }>`
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 55%, transparent);
  background: ${(props) =>
    props.$active
      ? 'color-mix(in srgb, var(--dl-accent) 85%, transparent)'
      : 'transparent'};

  &:last-child {
    border-bottom: none;
  }
`;

/** 列表选择区域 */
export const SelectArea = styled.button`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  min-width: 0;
  padding: 4px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-foreground);
  text-align: left;
  cursor: pointer;

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 行标题 */
export const RowTitle = styled.span`
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 行元信息 */
export const RowMeta = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 详情面板 */
export const DetailPanel = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--dl-border);
  border-radius: 10px;
  background: var(--dl-card);
  overflow: auto;
`;

/** 详情头部 */
export const DetailHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 20px 14px;
  border-bottom: 1px solid var(--dl-border);
`;

/** 标题区 */
export const DetailTitleBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 详情标题 */
export const DetailTitle = styled.h2`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  overflow-wrap: anywhere;
`;

/** 详情元信息 */
export const DetailMeta = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 详情描述 */
export const DetailDesc = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;
