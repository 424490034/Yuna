// info EdgeHeader — Edge AI 面板头部：标签上下文、生成状态与关闭入口
// info 标签上下文来自 useTabContext（URL 主机名 + 页面标题），会话操作拆至 EdgeSessionSelect
import React, { useMemo } from 'react';
import styled from 'styled-components';
import type { YunaPanelSessionItem } from '../../../../ai/yunaPanel/types';
import type { EdgeTabInfo } from '../types';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { Spacing } from '../../../../../styles/Spacing';
import { EdgeSessionSelect } from './EdgeSessionSelect';

// info 从标签页 URL 提取主机名（非法 URL 原样展示）
function hostnameOf(url: string | undefined): string {
  const raw = (url ?? '').trim();
  if (!raw) {
    return '';
  }
  try {
    return new URL(raw).hostname;
  } catch {
    return raw;
  }
}

// info 头部根容器：两行布局（标题行 + 会话操作行）
const HeaderBar = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.SM} ${Spacing.MD};
  border-bottom: 1px solid ${Color.EdgeWhiteAlpha08};
`;

// info 标题行
const HeaderTop = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Spacing.SM};
`;

// info 标题、主机名与生成状态
const HeaderTitleGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

// info 页面标题
const HeaderTitle = styled.span`
  overflow: hidden;
  color: ${Color.EdgeWhiteAlpha82};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 页面 URL 主机名
const HeaderHostname = styled.span`
  overflow: hidden;
  color: ${Color.EdgeWhiteAlpha45};
  font-size: ${FontSize.XSmall};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 生成中状态文案
const StreamingStatus = styled.span`
  flex-shrink: 0;
  color: ${Color.Primary};
  font-size: ${FontSize.XSmall};
`;

// info 关闭按钮
const CloseButton = styled.button`
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: ${Color.EdgeWhiteAlpha45};
  cursor: pointer;
  font-size: ${FontSize.Medium};
  line-height: 1;

  &:hover {
    background: ${Color.EdgeWhiteAlpha08};
    color: ${Color.White};
  }
`;

// info 组件 Props
export interface EdgeHeaderProps {
  // info 当前标签页上下文
  tabInfo: EdgeTabInfo | null;
  // info 无标签页上下文时的兜底标题
  title?: string;
  // info 宿主是否正在生成
  isStreaming: boolean;
  // info 可切换会话
  sessions: ReadonlyArray<YunaPanelSessionItem>;
  // info 当前会话标识
  activeSessionId: string | null;
  // info 会话列表加载中
  sessionsLoading?: boolean;
  // info 新建会话
  onCreateSession?: () => void | Promise<void>;
  // info 切换会话
  onSelectSession?: (id: string) => void | Promise<void>;
  // info 关闭面板
  onClose?: () => void;
}

// info Edge 面板头部
export const EdgeHeader: React.FC<EdgeHeaderProps> = ({
  tabInfo,
  title = 'Edge AI 助手',
  isStreaming,
  sessions,
  activeSessionId,
  sessionsLoading = false,
  onCreateSession,
  onSelectSession,
  onClose,
}) => {
  // info 标题优先取标签页标题，缺失时回退兜底标题
  const displayTitle = useMemo(
    () => tabInfo?.title?.trim() || title,
    [tabInfo?.title, title],
  );

  // info 标签页 URL 主机名
  const hostname = useMemo(() => hostnameOf(tabInfo?.url), [tabInfo?.url]);

  return (
    <HeaderBar>
      <HeaderTop>
        <HeaderTitleGroup>
          <HeaderTitle title={displayTitle}>{displayTitle}</HeaderTitle>
          {hostname ? <HeaderHostname>{hostname}</HeaderHostname> : null}
          {isStreaming ? <StreamingStatus>生成中…</StreamingStatus> : null}
        </HeaderTitleGroup>
        {onClose ? (
          <CloseButton type="button" aria-label="关闭 AI 助手" onClick={onClose}>
            ×
          </CloseButton>
        ) : null}
      </HeaderTop>
      <EdgeSessionSelect
        sessions={sessions}
        activeSessionId={activeSessionId}
        sessionsLoading={sessionsLoading}
        onCreateSession={onCreateSession}
        onSelectSession={onSelectSession}
      />
    </HeaderBar>
  );
};
