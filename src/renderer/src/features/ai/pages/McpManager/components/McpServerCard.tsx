// info MCP Server 卡片组件
import React, { useCallback } from 'react';
import { Button, Tag, Tooltip, Popconfirm } from 'antd';
import {
  EditOutlined,
  DeleteOutlined,
  LinkOutlined,
  DisconnectOutlined,
  ApiOutlined,
  CloudServerOutlined,
  WifiOutlined,
  EyeOutlined,
  DatabaseOutlined,
  ReloadOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type {
  McpServerConfig,
  McpServerRuntimeInfo,
} from '../../../../../../../main/utils/aiRuntime/mcp/types';
import { BuiltinBadge } from './BuiltinBadge';

// info 卡片容器
const CardWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.6);
  backdrop-filter: blur(10px);
  transition: all 0.2s ease;
  gap: 16px;

  &:hover {
    border-color: ${Color.BorderPrimary};
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
  }
`;

// info 左侧信息
const InfoSection = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  flex: 1;
  overflow: hidden;
  min-width: 0;
`;

// info 图标
const ServerIcon = styled.div<{ $connected: boolean }>`
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: ${(props) =>
    props.$connected ? Color.PrimaryLight : Color.BackgroundPrimary};
  border: 1px solid
    ${(props) => (props.$connected ? Color.Primary : Color.BorderColorTwo)};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
  color: ${(props) => (props.$connected ? Color.Primary : Color.TextDesc)};
`;

// info 文字区
const TextSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  overflow: hidden;
  min-width: 0;
`;

// info 名称行
const NameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 名称
const ServerName = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

// info 传输类型标签
const TransportTag = styled.span`
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 10px;
  background: ${Color.BackgroundPrimary};
  color: ${Color.TextSecondary};
  border: 1px solid ${Color.BorderColorTwo};
`;

// info 详情行
const DetailRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 状态标签
const StatusBadge = styled.span<{ $status: string }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: ${FontWeight.Medium};
  color: ${(props) =>
    props.$status === 'connected'
      ? Color.Success
      : props.$status === 'connecting' || props.$status === 'reconnecting'
        ? Color.Warning
        : Color.TextDesc};
  background: ${(props) =>
    props.$status === 'connected'
      ? 'rgba(82,196,26,0.1)'
      : props.$status === 'connecting' || props.$status === 'reconnecting'
        ? 'rgba(250,173,20,0.1)'
        : Color.BackgroundPrimary};
`;

// info 右侧操作
const ActionsSection = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
`;

// info 状态文本映射
const STATUS_LABELS: Record<string, string> = {
  disconnected: '未连接',
  connecting: '连接中',
  connected: '已连接',
  reconnecting: '重连中',
  crashed: '已崩溃',
  error: '配置错误',
};

// info 组件 Props
interface McpServerCardProps {
  server: McpServerConfig;
  runtime?: McpServerRuntimeInfo;
  onEdit: (server: McpServerConfig) => void;
  onDelete: (serverId: string) => void;
  onToggleConnect: (serverId: string, currentStatus: string) => void;
  onShowDetail: (server: McpServerConfig) => void;
  // info 重启 server(断开→重连,仅用户 server)
  onRestart?: (serverId: string) => void;
  // info 是否需要 API Key 配置（内置 server 专用）
  needsConfig?: boolean;
  // info 打开配置弹窗回调
  onConfig?: (builtinId: string) => void;
}

// info 传输类型图标映射
const TRANSPORT_ICONS: Record<string, React.ReactNode> = {
  stdio: <CloudServerOutlined />,
  sse: <WifiOutlined />,
  streamableHttp: <ApiOutlined />,
  inMemory: <DatabaseOutlined />,
};

export const McpServerCard: React.FC<McpServerCardProps> = ({
  server,
  runtime,
  onEdit,
  onDelete,
  onToggleConnect,
  onShowDetail,
  onRestart,
  needsConfig,
  onConfig,
}) => {
  // info 内置 server 标识(不可启停/删除/编辑)
  const isBuiltin = Boolean(server.isBuiltin);
  const status = runtime?.status ?? 'disconnected';
  const isConnected = status === 'connected';
  const statusLabel = STATUS_LABELS[status] || status;

  const handleEdit = useCallback(() => onEdit(server), [server, onEdit]);
  const handleDelete = useCallback(
    () => onDelete(server.id),
    [server.id, onDelete],
  );
  const handleRestart = useCallback(
    () => onRestart?.(server.id),
    [server.id, onRestart],
  );
  const handleShowDetail = useCallback(
    () => onShowDetail(server),
    [server, onShowDetail],
  );
  const handleToggle = useCallback(
    () => onToggleConnect(server.id, status),
    [server.id, status, onToggleConnect],
  );
  const handleConfig = useCallback(() => {
    if (onConfig && server.builtinId) {
      onConfig(server.builtinId);
    }
  }, [onConfig, server.builtinId]);

  return (
    <CardWrapper>
      <InfoSection>
        <ServerIcon $connected={isConnected}>
          {TRANSPORT_ICONS[server.transport] || <ApiOutlined />}
        </ServerIcon>
        <TextSection>
          <NameRow>
            <ServerName>{server.name}</ServerName>
            {isBuiltin && <BuiltinBadge />}
            {needsConfig && (
              <Tag color="error" style={{ margin: 0, fontSize: 10 }}>
                需配置
              </Tag>
            )}
            <TransportTag>{server.transport}</TransportTag>
            <StatusBadge $status={status}>{statusLabel}</StatusBadge>
            {isConnected && runtime?.toolCount !== undefined && (
              <span style={{ fontSize: 11, color: Color.TextDesc }}>
                {runtime.toolCount} 个工具
              </span>
            )}
          </NameRow>
          <DetailRow>
            {server.transport === 'stdio' ? (
              <span>
                {server.command} {server.args?.join(' ')}
              </span>
            ) : server.transport === 'inMemory' ? (
              <span>{server.builtinId || '进程内内置 server'}</span>
            ) : (
              <span>{server.baseUrl}</span>
            )}
          </DetailRow>
          <DetailRow>
            {server.autoStart && (
              <Tag color="green" style={{ margin: 0, fontSize: 10 }}>
                自动连接
              </Tag>
            )}
            {server.source === 'imported' && (
              <Tag color="purple" style={{ margin: 0, fontSize: 10 }}>
                已导入
              </Tag>
            )}
            {server.source === 'market' && (
              <Tag color="cyan" style={{ margin: 0, fontSize: 10 }}>
                市场
              </Tag>
            )}
            {server.shareWithOpenclaw && (
              <Tag color="blue" style={{ margin: 0, fontSize: 10 }}>
                OpenClaw 共享
              </Tag>
            )}
          </DetailRow>
        </TextSection>
      </InfoSection>

      <ActionsSection>
        <Tooltip
          title={
            isBuiltin
              ? '内置 server 不可手动启停'
              : isConnected
                ? '断开'
                : '连接'
          }
        >
          <Button
            size="small"
            type={isConnected ? 'default' : 'primary'}
            icon={isConnected ? <DisconnectOutlined /> : <LinkOutlined />}
            onClick={handleToggle}
            danger={isConnected}
            disabled={isBuiltin || status === 'connecting'}
          >
            {isConnected ? '断开' : '连接'}
          </Button>
        </Tooltip>
        <Tooltip title="详情">
          <Button
            size="small"
            icon={<EyeOutlined />}
            onClick={handleShowDetail}
          />
        </Tooltip>
        {needsConfig && (
          <Tooltip title="配置 API Key">
            <Button size="small" icon={<SettingOutlined />} onClick={handleConfig}>
              配置
            </Button>
          </Tooltip>
        )}
        <Tooltip title={isBuiltin ? '内置 server 不可编辑' : '编辑'}>
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={handleEdit}
            disabled={isBuiltin}
          />
        </Tooltip>
        <Tooltip title={isBuiltin ? '内置 server 不可重启' : '重启'}>
          <Button
            size="small"
            icon={<ReloadOutlined />}
            onClick={handleRestart}
            disabled={isBuiltin}
          />
        </Tooltip>
        <Popconfirm
          title="确认删除"
          description={`确定要删除 ${server.name} 吗？`}
          onConfirm={handleDelete}
          okText="确认"
          cancelText="取消"
          disabled={isBuiltin}
        >
          <Tooltip title={isBuiltin ? '内置 server 不可删除' : '删除'}>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              disabled={isBuiltin}
            />
          </Tooltip>
        </Popconfirm>
      </ActionsSection>
    </CardWrapper>
  );
};
