// info [P4 待删除] 当前无引用：Edge 侧栏已切换 yuna 面板，页面上下文信息保留至 P4 清理
import { useMemo, type JSX } from 'react';
import { Tooltip } from 'antd';
import type { EdgeTabInfo } from '../types';
import { ContextCard } from '../../../../../components/ai/shared';
import { InfoWrapper, FaviconImg, TitleText, UrlText, EmptyText } from '../styles';

// info EdgeContextInfo Props
interface EdgeContextInfoProps {
  // info 当前标签页信息
  tabInfo: EdgeTabInfo | null;
}

// info 当前页面上下文信息卡片
// info 展示当前标签页的标题、URL 和图标
export function EdgeContextInfo(props: EdgeContextInfoProps): JSX.Element {
  const { tabInfo } = props;

  // info 截断标题（最多2行）
  const truncatedTitle = useMemo(() => {
    if (!tabInfo?.title) return null;

    return tabInfo.title.length > 80 ? tabInfo.title.slice(0, 80) + '...' : tabInfo.title;
  }, [tabInfo?.title]);

  // info 截断 URL（单行）
  const truncatedUrl = useMemo(() => {
    if (!tabInfo?.url) return null;

    return tabInfo.url.length > 100 ? tabInfo.url.slice(0, 100) + '...' : tabInfo.url;
  }, [tabInfo?.url]);

  // info 空态
  if (!tabInfo) {
    return (
      <ContextCard>
        <EmptyText>暂无打开的页面</EmptyText>
      </ContextCard>
    );
  }

  return (
    <ContextCard>
      <InfoWrapper>
        {tabInfo.favicon ? (
          <FaviconImg src={tabInfo.favicon} alt="" />
        ) : (
          <FaviconImg as="span">{'🌐'}</FaviconImg>
        )}
        <Tooltip title={tabInfo.title}>
          <TitleText>{truncatedTitle || '无标题'}</TitleText>
        </Tooltip>
        <Tooltip title={tabInfo.url}>
          <UrlText>{truncatedUrl || ''}</UrlText>
        </Tooltip>
      </InfoWrapper>
    </ContextCard>
  );
}
