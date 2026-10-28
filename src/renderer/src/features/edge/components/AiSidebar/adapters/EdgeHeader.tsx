// info EdgeHeader — Edge AI 面板头部：标签上下文、生成状态与关闭入口
// info 标签上下文来自 useTabContext（URL 主机名 + 页面标题），会话操作拆至 EdgeSessionSelect
import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { CameraOutlined } from '@ant-design/icons';
import type { YunaPanelSessionItem } from '../../../../ai/yunaPanel/types';
import type { EdgeTabInfo } from '../types';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { Spacing } from '../../../../../styles/Spacing';
import { ContextProjectBar } from '../../../../ai/yunaPanel/ContextProjectBar';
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

// info 头部右侧操作区
const HeaderActions = styled.div`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: ${Spacing.XS};
`;

// info 截图按钮（已附加时高亮，截图中显示忙碌态）
const ScreenshotButton = styled.button<{ $attached: boolean; $pending: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 6px;
  border: none;
  border-radius: 4px;
  background: ${({ $attached }) => ($attached ? Color.PrimaryLight : 'transparent')};
  color: ${({ $attached }) => ($attached ? Color.Primary : Color.EdgeWhiteAlpha55)};
  cursor: ${({ $pending }) => ($pending ? 'progress' : 'pointer')};
  font-size: ${FontSize.XSmall};
  line-height: 1;
  &:hover:not(:disabled) {
    background: ${Color.EdgeWhiteAlpha08};
    color: ${Color.White};
  }
  &:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }
`;

// info 已附加截图提示
const ScreenshotHint = styled.span`
  flex-shrink: 0;
  color: ${Color.Primary};
  font-size: ${FontSize.XSmall};
`;

// info 截图错误提示
const HeaderError = styled.div`
  color: ${Color.Error};
  font-size: ${FontSize.XSmall};
  line-height: 1.3;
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
  // info 当前模型是否支持图片输入（截图入口门禁）
  screenshotSupported?: boolean;
  // info 已附加截图虚拟路径
  screenshotId?: string | null;
  // info 截图进行中
  screenshotPending?: boolean;
  // info 截图失败原因
  screenshotError?: string | null;
  // info 截取当前页面
  onCaptureScreenshot?: () => void | Promise<void>;
  // info 新建会话
  onCreateSession?: () => void | Promise<void>;
  // info 切换会话
  onSelectSession?: (id: string) => void | Promise<void>;
  // info 项目栏（缺省不渲染）
  projectBar?: React.ComponentProps<typeof ContextProjectBar>;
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
  screenshotSupported = false,
  screenshotId = null,
  screenshotPending = false,
  screenshotError = null,
  onCaptureScreenshot,
  onCreateSession,
  onSelectSession,
  projectBar,
  onClose,
}) => {
  // info 标题优先取标签页标题，缺失时回退兜底标题
  const displayTitle = useMemo(
    () => tabInfo?.title?.trim() || title,
    [tabInfo?.title, title],
  );
  // info 标签页 URL 主机名
  const hostname = useMemo(() => hostnameOf(tabInfo?.url), [tabInfo?.url]);
  // info 截图入口是否可用（视觉模型门禁 + 防重复点击）
  const screenshotDisabled = !screenshotSupported || screenshotPending || !onCaptureScreenshot;
  // info 触发截图（异步动作不阻塞渲染）
  const handleCaptureScreenshot = useCallback(() => {
    void onCaptureScreenshot?.();
  }, [onCaptureScreenshot]);
  return (
    <HeaderBar>
      <HeaderTop>
        <HeaderTitleGroup>
          <HeaderTitle title={displayTitle}>{displayTitle}</HeaderTitle>
          {hostname ? <HeaderHostname>{hostname}</HeaderHostname> : null}
          {isStreaming ? <StreamingStatus>生成中…</StreamingStatus> : null}
        </HeaderTitleGroup>
        <HeaderActions>
          {screenshotId ? <ScreenshotHint>已附加截图</ScreenshotHint> : null}
          <ScreenshotButton
            type="button"
            $attached={Boolean(screenshotId)}
            $pending={screenshotPending}
            disabled={screenshotDisabled}
            aria-label="截图当前页面"
            aria-busy={screenshotPending}
            title={screenshotSupported ? '截图当前页面' : '当前模型不支持图片输入'}
            onClick={handleCaptureScreenshot}
          >
            <CameraOutlined />
            {screenshotPending ? '截图中…' : null}
          </ScreenshotButton>
          {onClose ? (
            <CloseButton type="button" aria-label="关闭 AI 助手" onClick={onClose}>
              ×
            </CloseButton>
          ) : null}
        </HeaderActions>
      </HeaderTop>
      {screenshotError ? <HeaderError role="alert">{screenshotError}</HeaderError> : null}
      {projectBar ? <ContextProjectBar {...projectBar} /> : null}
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
