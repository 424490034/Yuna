/**
 * 渠道详情组件
 * 展示渠道的账号列表、状态、操作按钮
 */
import { useMemo, useCallback } from 'react';
import { Button, Select } from 'antd';
import {
  PlusOutlined,
  DeleteOutlined,
  LinkOutlined,
  DisconnectOutlined,
  EditOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import type { ChannelAccountGroup, ChannelAccountInfo, AgentSummary } from '../../apis/channel';
import { getChannelMeta, getStatusLabel, getStatusColor } from './channelTypes';
import {
  ChannelInfoCard,
  ChannelInfoHeader,
  ChannelBigIcon,
  ChannelDisplayName,
  ChannelTypeLabel,
  ChannelDescription,
  StatusIndicator,
  StatusDot,
  AccountList,
  AccountCard,
  AccountInfo,
  AccountName,
  AccountStatus,
  AccountError,
  AccountActions,
  BindLabel,
  SectionTitle,
  NoAccounts,
} from './styles';

/* 删除目标 */
export interface DeleteTarget {
  channelType: string;
  accountId?: string;
}

/* 渠道详情属性 */
interface ChannelDetailProps {
  /* 渠道分组 */
  group: ChannelAccountGroup;
  /* Agent 列表 */
  agents: AgentSummary[];
  /* 添加账号 */
  onAddAccount: (channelType: string) => void;
  /* 编辑账号 */
  onEditAccount: (channelType: string, accountId: string) => void;
  /* 删除渠道/账号 */
  onDelete: (target: DeleteTarget) => void;
  /* 绑定 Agent */
  onBindAgent: (channelType: string, accountId: string, agentId: string) => void;
  /* 连接渠道 */
  onConnect: (channelType: string, accountId: string) => void;
  /* 断开渠道 */
  onDisconnect: (channelType: string, accountId: string) => void;
  /* 查看日志 */
  onViewLogs: (channelType: string, accountId: string) => void;
  /* 加载中操作 */
  loadingAction?: string;
}

/**
 * 渠道详情组件
 */
export function ChannelDetail({
  group,
  agents,
  onAddAccount,
  onEditAccount,
  onDelete,
  onBindAgent,
  onConnect,
  onDisconnect,
  onViewLogs,
  loadingAction,
}: ChannelDetailProps) {
  const meta = getChannelMeta(group.channelType);

  /* Agent 选择选项 */
  const agentOptions = useMemo(
    () => [
      { value: '', label: '未分配' },
      ...agents.map((agent) => ({
        value: agent.id,
        label: agent.isDefault ? `${agent.name}（默认）` : agent.name,
      })),
    ],
    [agents],
  );

  /* 整体状态颜色 */
  const statusColor = getStatusColor(group.status);

  /* 绑定 Agent 处理 */
  const handleBindAgent = useCallback(
    (accountId: string, agentId: string) => {
      onBindAgent(group.channelType, accountId, agentId);
    },
    [group.channelType, onBindAgent],
  );

  return (
    <div>
      {/* 渠道信息卡片 */}
      <ChannelInfoCard>
        <ChannelInfoHeader>
          <ChannelBigIcon>{meta?.icon || '💬'}</ChannelBigIcon>
          <div>
            <ChannelDisplayName>{meta?.name || group.channelType}</ChannelDisplayName>
            <ChannelTypeLabel>{group.channelType}</ChannelTypeLabel>
          </div>
          <StatusIndicator style={{ marginLeft: 'auto' }}>
            <StatusDot $color={statusColor} />
            <span>{getStatusLabel(group.status)}</span>
          </StatusIndicator>
        </ChannelInfoHeader>
        <ChannelDescription>
          {meta?.description || '接入 AI 对话'}
        </ChannelDescription>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => onAddAccount(group.channelType)}
          >
            添加账号
          </Button>
          <Button
            danger
            icon={<DeleteOutlined />}
            onClick={() => onDelete({ channelType: group.channelType })}
          >
            删除渠道
          </Button>
        </div>
      </ChannelInfoCard>

      {/* 账号列表 */}
      <SectionTitle>
        账号列表 ({group.accounts.length})
      </SectionTitle>

      {group.accounts.length === 0 ? (
        <NoAccounts>
          暂无账号，点击&quot;添加账号&quot;开始配置
        </NoAccounts>
      ) : (
        <AccountList>
          {group.accounts.map((account) => (
            <AccountItem
              key={`${group.channelType}-${account.accountId}`}
              account={account}
              channelType={group.channelType}
              agentOptions={agentOptions}
              onEdit={onEditAccount}
              onDelete={onDelete}
              onBindAgent={handleBindAgent}
              onConnect={onConnect}
              onDisconnect={onDisconnect}
              onViewLogs={onViewLogs}
              loadingAction={loadingAction}
            />
          ))}
        </AccountList>
      )}
    </div>
  );
}

/* 单个账号项 */
interface AccountItemProps {
  account: ChannelAccountInfo;
  channelType: string;
  agentOptions: { value: string; label: string }[];
  onEdit: (channelType: string, accountId: string) => void;
  onDelete: (target: DeleteTarget) => void;
  onBindAgent: (accountId: string, agentId: string) => void;
  onConnect: (channelType: string, accountId: string) => void;
  onDisconnect: (channelType: string, accountId: string) => void;
  onViewLogs: (channelType: string, accountId: string) => void;
  loadingAction?: string;
}

function AccountItem({
  account,
  channelType,
  agentOptions,
  onEdit,
  onDelete,
  onBindAgent,
  onConnect,
  onDisconnect,
  onViewLogs,
  loadingAction,
}: AccountItemProps) {
  const accountStatusColor = getStatusColor(account.status);
  const isConnected = account.status === 'connected';
  const actionKey = `${channelType}:${account.accountId}`;
  const isActionLoading = loadingAction === actionKey;

  return (
    <AccountCard>
      <AccountInfo>
        <StatusDot $color={accountStatusColor} />
        <div>
          <AccountName>
            {account.accountId === 'default' && account.name === account.accountId
              ? '主账号'
              : account.name}
          </AccountName>
          <AccountStatus>{getStatusLabel(account.status)}</AccountStatus>
          {account.lastError && (
            <AccountError>{account.lastError}</AccountError>
          )}
        </div>
      </AccountInfo>
      <AccountActions>
        <BindLabel>绑定 Agent</BindLabel>
        <Select
          size="small"
          style={{ width: 140 }}
          value={account.agentId || ''}
          options={agentOptions}
          onChange={(value) => {
            onBindAgent(account.accountId, value);
          }}
        />
        {isConnected ? (
          <Button
            size="small"
            icon={<DisconnectOutlined />}
            loading={isActionLoading}
            onClick={() => onDisconnect(channelType, account.accountId)}
          >
            断开
          </Button>
        ) : (
          <Button
            size="small"
            type="primary"
            icon={<LinkOutlined />}
            loading={isActionLoading}
            onClick={() => onConnect(channelType, account.accountId)}
          >
            连接
          </Button>
        )}
        <Button
          size="small"
          icon={<EditOutlined />}
          onClick={() => onEdit(channelType, account.accountId)}
        >
          编辑
        </Button>
        <Button
          size="small"
          icon={<FileTextOutlined />}
          onClick={() => onViewLogs(channelType, account.accountId)}
        />
        <Button
          size="small"
          danger
          icon={<DeleteOutlined />}
          onClick={() => onDelete({ channelType, accountId: account.accountId })}
        />
      </AccountActions>
    </AccountCard>
  );
}