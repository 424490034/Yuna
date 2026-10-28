// info 渠道页主内容：左侧渠道菜单、错误提示与右侧账号详情
import { useCallback, useMemo } from 'react';
import { Alert, Button } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import type { AgentSummary, ChannelAccountGroup } from '../../../apis/channel';
import { ChannelDetail, type DeleteTarget } from '../ChannelDetail';
import { AVAILABLE_CHANNELS, getStatusColor } from '../channelTypes';
import {
  Actions,
  ChannelMenuItem,
  ChannelsLayout,
  ContentArea,
  EmptyState,
  ErrorBanner,
  Header,
  HeaderTitle,
  MenuIcon,
  MenuName,
  MenuStatusDot,
  Sidebar,
  SidebarTitle,
} from '../styles';

// info 主内容属性
interface ChannelsContentPanelProps {
  selectedType: string;
  selectedGroup: ChannelAccountGroup | undefined;
  channels: ChannelAccountGroup[];
  agents: AgentSummary[];
  error: string | null;
  refreshing: boolean;
  busyKeys: string[];
  onSelectType: (channelType: string) => void;
  onRefresh: () => void;
  onAddAccount: (channelType: string) => void;
  onEditAccount: (channelType: string, accountId: string) => void;
  onDelete: (target: DeleteTarget) => void;
  onBindAgent: (channelType: string, accountId: string, agentId: string) => void;
  onConnect: (channelType: string, accountId: string) => void;
  onDisconnect: (channelType: string, accountId: string) => void;
  onViewLogs: (channelType: string, accountId: string) => void;
}

/**
 * 渠道页主内容
 */
export function ChannelsContentPanel({
  selectedType,
  selectedGroup,
  channels,
  agents,
  error,
  refreshing,
  busyKeys,
  onSelectType,
  onRefresh,
  onAddAccount,
  onEditAccount,
  onDelete,
  onBindAgent,
  onConnect,
  onDisconnect,
  onViewLogs,
}: ChannelsContentPanelProps) {
  /* 已配置渠道类型集合 */
  const configuredTypes = useMemo(
    () => new Set(channels.map((group) => group.channelType)),
    [channels],
  );

  /* 获取渠道整体状态颜色 */
  const getGroupStatusColor = useCallback(
    (type: string): string => {
      const group = channels.find((item) => item.channelType === type);
      return getStatusColor(group?.status || 'disconnected');
    },
    [channels],
  );

  return (
    <ChannelsLayout>
      {/* 渠道菜单 */}
      <Sidebar>
        <SidebarTitle>支持渠道</SidebarTitle>
        {AVAILABLE_CHANNELS.map((channel) => {
          const isConfigured = configuredTypes.has(channel.type);
          const statusColor = getGroupStatusColor(channel.type);
          return (
            <ChannelMenuItem
              key={channel.type}
              $active={selectedType === channel.type}
              onClick={() => onSelectType(channel.type)}
            >
              <MenuIcon>{channel.icon}</MenuIcon>
              <MenuName>{channel.name}</MenuName>
              {isConfigured && <MenuStatusDot $color={statusColor} />}
            </ChannelMenuItem>
          );
        })}
      </Sidebar>

      {/* 右侧内容 */}
      <ContentArea>
        <Header>
          <HeaderTitle>
            {selectedType
              ? AVAILABLE_CHANNELS.find((item) => item.type === selectedType)?.name || '渠道配置'
              : '渠道配置'}
          </HeaderTitle>
          <Actions>
            <Button icon={<ReloadOutlined />} loading={refreshing} onClick={onRefresh}>
              刷新
            </Button>
          </Actions>
        </Header>

        {error && (
          <ErrorBanner>
            <Alert
              type="error"
              showIcon
              message={error}
              action={
                <Button size="small" onClick={onRefresh}>
                  重试
                </Button>
              }
            />
          </ErrorBanner>
        )}

        {selectedGroup ? (
          <ChannelDetail
            group={selectedGroup}
            agents={agents}
            onAddAccount={onAddAccount}
            onEditAccount={onEditAccount}
            onDelete={onDelete}
            onBindAgent={onBindAgent}
            onConnect={onConnect}
            onDisconnect={onDisconnect}
            onViewLogs={onViewLogs}
            loadingActions={busyKeys}
          />
        ) : selectedType ? (
          /* 渠道已选但未配置 */
          <EmptyState>
            <p>该渠道尚未配置</p>
            <Button type="primary" onClick={() => onAddAccount(selectedType)}>
              添加账号
            </Button>
          </EmptyState>
        ) : (
          <EmptyState>
            <p>请从左侧选择一个渠道</p>
          </EmptyState>
        )}
      </ContentArea>
    </ChannelsLayout>
  );
}
