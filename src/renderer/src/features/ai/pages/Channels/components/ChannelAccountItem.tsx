// info 单个渠道账号项：状态、Agent 绑定与连接/日志/编辑操作
import { Button, Select } from 'antd';
import {
  DeleteOutlined,
  DisconnectOutlined,
  EditOutlined,
  FileTextOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import type { ChannelAccountInfo } from '../../../apis/channel';
import type { DeleteTarget } from '../ChannelDetail';
import { getStatusColor, getStatusLabel } from '../channelTypes';
import {
  AccountActions,
  AccountCard,
  AccountError,
  AccountInfo,
  AccountName,
  AccountStatus,
  BindLabel,
  StatusDot,
} from '../styles';

// info 账号项属性
interface ChannelAccountItemProps {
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
  loadingActions?: string[];
}

/**
 * 单个账号项
 * 连接/断开与绑定操作在请求期间展示 loading 并禁用重复操作
 */
export function ChannelAccountItem({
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
  loadingActions,
}: ChannelAccountItemProps) {
  const accountStatusColor = getStatusColor(account.status);
  const isConnected = account.status === 'connected';
  const actionKey = `${channelType}:${account.accountId}`;
  const isActionLoading =
    loadingAction === actionKey || (loadingActions?.includes(actionKey) ?? false);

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
          {account.lastError && <AccountError>{account.lastError}</AccountError>}
        </div>
      </AccountInfo>
      <AccountActions>
        <BindLabel>绑定 Agent</BindLabel>
        <Select
          size="small"
          style={{ width: 140 }}
          value={account.agentId || ''}
          options={agentOptions}
          loading={isActionLoading}
          disabled={isActionLoading}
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
