import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 页面标签行 */
export const PageTabsRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
`;

/** 页面工具栏 */
export const PageToolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding-bottom: 12px;
`;

/** 搜索框容器 */
export const SearchField = styled.div`
  flex: 1 1 240px;
  max-width: 360px;
  margin-right: auto;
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
  gap: 10px;
  padding: 14px;
  border-bottom: 1px solid var(--dl-border);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 列表头部操作区 */
export const ListHeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 排序状态提示 */
export const OrderStatus = styled.div<{ $error?: boolean }>`
  padding: 6px 12px;
  border-bottom: 1px solid var(--dl-border);
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: ${(props) =>
    props.$error ? 'var(--dl-destructive)' : 'var(--dl-muted-foreground)'};
  overflow-wrap: anywhere;
`;

/** 行内排序操作区 */
export const OrderControls = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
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
  gap: 10px;
  padding: 10px 12px;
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
  gap: 5px;
  min-width: 0;
  padding: 6px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--dl-foreground);
  text-align: left;
  cursor: pointer;

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 行操作区 */
export const RowActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 行标题 */
export const RowTitle = styled.span`
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1.4;
`;

/** 行元信息 */
export const RowMeta = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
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
  padding: 20px 22px 16px;
  border-bottom: 1px solid var(--dl-border);
`;

/** 标题区 */
export const DetailTitleBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
`;

/** 详情标题 */
export const DetailTitle = styled.h2`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.4;
  overflow-wrap: anywhere;
`;

/** 详情元信息 */
export const DetailMeta = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 详情描述 */
export const DetailDesc = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 官方插件市场区块 */
export const MarketplaceSection = styled.section`
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px;
  margin-bottom: 18px;
  border: 1px solid var(--dl-border);
  border-radius: 10px;
  background: var(--dl-card);
`;

/** 官方插件市场头部 */
export const MarketplaceHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
`;

/** 官方插件市场标题区 */
export const MarketplaceTitleBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
`;

/** 官方插件市场标题 */
export const MarketplaceTitle = styled.h3`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.4;
`;

/** 官方插件市场说明 */
export const MarketplaceHint = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 官方插件卡片网格 */
export const MarketplaceGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 14px;
`;

/** 官方插件卡片 */
export const MarketplaceCard = styled.article<{ $clickable?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: var(--dl-background);
  cursor: ${(props) => (props.$clickable ? 'pointer' : 'default')};

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 官方插件卡片头部 */
export const MarketplaceCardHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
`;

/** 官方插件名称区 */
export const MarketplaceCardTitleBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 官方插件名称 */
export const MarketplaceCardTitle = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  overflow-wrap: anywhere;
`;

/** 官方插件元信息 */
export const MarketplaceCardMeta = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 官方插件描述 */
export const MarketplaceCardDesc = styled.p`
  margin: 0;
  flex: 1;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 官方插件警告折叠区 */
export const MarketplaceWarnings = styled.details`
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 45%, transparent);
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 官方插件警告摘要 */
export const MarketplaceWarningsSummary = styled.summary`
  padding: 10px 14px;
  line-height: 1.5;
  cursor: pointer;
  color: var(--dl-foreground);
`;

/** 官方插件警告列表 */
export const MarketplaceWarningList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 14px 12px;
`;

/** 官方插件警告条目 */
export const MarketplaceWarningRow = styled.span`
  line-height: 1.7;
  overflow-wrap: anywhere;
`;

/** 官方插件市场空态 */
export const MarketplaceEmpty = styled.p`
  margin: 0;
  padding: 12px;
  border: 1px dashed var(--dl-border);
  border-radius: 8px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
  text-align: center;
`;

/** 市场源设置行 */
export const MarketplaceSourceRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 1.2fr);
  gap: 18px;
  padding: 14px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: var(--dl-background);

  @media (max-width: 720px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

/** 市场源说明区 */
export const MarketplaceSourceField = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
`;

/** 市场源标签 */
export const MarketplaceSourceLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1.5;
`;

/** 市场源控件区 */
export const MarketplaceSourceControls = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  min-width: 0;
`;

/** 市场源输入框容器 */
export const MarketplaceSourceInput = styled.div`
  flex: 1 1 220px;
  min-width: 0;
`;

/** 市场状态文本 */
export const MarketplaceStatus = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 市场错误文本 */
export const MarketplaceError = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-destructive);
  overflow-wrap: anywhere;
`;
