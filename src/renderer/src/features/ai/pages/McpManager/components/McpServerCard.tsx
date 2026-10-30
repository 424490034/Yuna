// info MCP Server 卡片组件
import React, { useCallback, useState } from 'react';
import { Card, Badge, Tag, Tooltip, Popconfirm, Button, Typography, Space, message } from 'antd';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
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
  SafetyCertificateOutlined,
  DragOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FloatingCard } from '../../../components/FloatingCard';
import type {
  McpServerConfig,
  McpServerRuntimeInfo,
} from '../../../../../../../main/utils/aiRuntime/mcp/types';
// info 混合态：信任校验仍走宿主旧路由（高级能力未切 yuna）
import { useMcpTrustServer } from '../../../../../apis/aiRuntime/mcp';
import { BuiltinBadge } from './BuiltinBadge';
import { TrustConfirmModal } from './TrustConfirmModal';

// info 卡片图标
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
  flex-wrap: wrap;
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

// info 操作栏容器 — 靠右排布
const ActionBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 4px 12px;
`;

// info 卡片样式覆盖（背景与边框由外层 FloatingCard 提供）
const StyledCard = styled(Card)<{ $connected: boolean }>`
  background: transparent;
  border: none;
  border-radius: 12px;

  .ant-card-body {
    padding: 16px 20px;
  }

  .ant-card-actions {
    border-radius: 0 0 12px 12px;
    background: transparent;

    li {
      text-align: right;
    }
  }
`;

// info 信任按钮（黄色警示）
const TrustButton = styled(Button)`
  &.ant-btn-primary {
    background-color: ${Color.Warning};
    border-color: ${Color.Warning};
  }
`;

// info 拖拽手柄
const DragHandle = styled.span`
  cursor: grab;
  color: ${Color.TextDesc};
  font-size: 16px;
  display: flex;
  align-items: center;
  padding: 4px;
  margin-right: 4px;
  flex-shrink: 0;
  user-select: none;

  &:active {
    cursor: grabbing;
  }

  &:hover {
    color: ${Color.TextColor};
  }
`;

// info 状态文本映射
const STATUS_LABELS: Record<string, string> = {
  disconnected: '未连接',
  connecting: '连接中',
  connected: '已连接',
  reconnecting: '重连中',
  crashed: '已崩溃',
  error: '配置错误',
  'pending-trust': '待信任',
};

// info 状态对应的 Badge 类型
const STATUS_BADGE_MAP: Record<string, 'success' | 'warning' | 'error' | 'default' | 'processing'> = {
  connected: 'success',
  connecting: 'warning',
  reconnecting: 'warning',
  disconnected: 'default',
  error: 'error',
  crashed: 'error',
  'pending-trust': 'processing',
};

// info 组件 Props
interface McpServerCardProps {
  server: McpServerConfig;
  runtime?: McpServerRuntimeInfo;
  // info 当前操作中的 serverId 集合（控制按钮 loading/禁用）
  busyServerIds?: string[];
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
  busyServerIds,
  onEdit,
  onDelete,
  onToggleConnect,
  onShowDetail,
  onRestart,
  needsConfig,
  onConfig,
}) => {
  // info 信任弹窗状态
  const [trustModalOpen, setTrustModalOpen] = useState(false);
  // info 信任确认加载中
  const [trustLoading, setTrustLoading] = useState(false);
  // info 信任 server hook
  const [, trustServer] = useMcpTrustServer();

  // info 内置 server 标识(不可启停/删除/编辑)
  const isBuiltin = Boolean(server.isBuiltin);
  const status = runtime?.status ?? 'disconnected';
  const isConnected = status === 'connected';
  const isPendingTrust = status === 'pending-trust';
  // info 当前 server 是否正在执行基础操作
  const isBusy = busyServerIds?.includes(server.id) ?? false;
  const isConnecting = status === 'connecting' || isBusy;
  const statusLabel = STATUS_LABELS[status] || status;
  const badgeStatus = STATUS_BADGE_MAP[status] || 'default';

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

  // info 打开信任确认弹窗
  const handleOpenTrust = useCallback(() => {
    setTrustModalOpen(true);
  }, []);

  // info 取消信任
  const handleCancelTrust = useCallback(() => {
    setTrustModalOpen(false);
  }, []);

  // info 确认信任 server
  const handleConfirmTrust = useCallback(async () => {
    setTrustLoading(true);
    try {
      const resp = await trustServer({ data: { serverId: server.id } });
      const info = resp?.data?.data;
      if (info?.status === 'connected') {
        setTrustModalOpen(false);
        message.success('已信任并连接成功');
      } else if (info?.status === 'pending-trust') {
        message.info('信任已确认，等待连接...');
      } else if (info?.status === 'error') {
        message.error(info.error || '信任失败，请检查配置');
      } else {
        setTrustModalOpen(false);
        message.success('已信任');
      }
    } catch (err) {
      message.error(
        `信任失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setTrustLoading(false);
    }
  }, [server.id, trustServer]);

  // info 传输类型标签颜色
  const transportTagColor =
    server.transport === 'stdio'
      ? 'default'
      : server.transport === 'sse'
        ? 'blue'
        : server.transport === 'streamableHttp'
          ? 'purple'
          : 'green';

  return (
    <>
      <FloatingCard style={{marginBottom:12}}>
        <StyledCard
          $connected={isConnected}
          size="small"
          actions={[
            <ActionBar key="actions">
              <Space size={4} wrap>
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
                    loading={isConnecting}
                    disabled={isBuiltin || isConnecting || isPendingTrust}
                  >
                    {isConnected ? '断开' : '连接'}
                  </Button>
                </Tooltip>
                {/* info 待信任状态:显示信任按钮(黄色警示) */}
                {isPendingTrust && (
                  <Tooltip title="此 Server 需要确认信任后才能启动">
                    <TrustButton
                      size="small"
                      type="primary"
                      icon={<SafetyCertificateOutlined />}
                      onClick={handleOpenTrust}
                      disabled={isBusy}
                    >
                      信任
                    </TrustButton>
                  </Tooltip>
                )}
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
                    disabled={isBuiltin || isBusy}
                  />
                </Tooltip>
                <Tooltip title={isBuiltin ? '内置 server 不可重启' : '重启'}>
                  <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    onClick={handleRestart}
                    loading={isBusy}
                    disabled={isBuiltin || isBusy}
                  />
                </Tooltip>
                <Popconfirm
                  getPopupContainer={getAiWindowContainer}
                  title="确认删除"
                  description={`确定要删除 ${server.name} 吗？`}
                  onConfirm={handleDelete}
                  okText="确认"
                  cancelText="取消"
                  disabled={isBuiltin || isBusy}
                >
                  <Tooltip title={isBuiltin ? '内置 server 不可删除' : '删除'}>
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      disabled={isBuiltin || isBusy}
                    />
                  </Tooltip>
                </Popconfirm>
              </Space>
            </ActionBar>,
          ]}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <DragHandle className="mcp-card-drag-handle">
              <DragOutlined />
            </DragHandle>
            <ServerIcon $connected={isConnected}>
              {TRANSPORT_ICONS[server.transport] || <ApiOutlined />}
            </ServerIcon>
            <TextSection>
              <NameRow>
                <Typography.Text strong style={{ fontSize: FontSize.Large }}>
                  {server.name}
                </Typography.Text>
                {isBuiltin && <BuiltinBadge />}
                {needsConfig && (
                  <Tag color="error" style={{ margin: 0, fontSize: 10 }}>
                    需配置
                  </Tag>
                )}
                <Tag color={transportTagColor} style={{ margin: 0, fontSize: 10, lineHeight: '18px' }}>
                  {server.transport}
                </Tag>
                <Badge status={badgeStatus} text={statusLabel} />
                {isConnected && runtime?.toolCount !== undefined && (
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                    {runtime.toolCount} 个工具
                  </Typography.Text>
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
          </div>
        </StyledCard>
      </FloatingCard>
      {/* info 信任确认弹窗 */}
      <TrustConfirmModal
        open={trustModalOpen}
        serverName={server.name}
        command={server.command ?? ''}
        args={server.args ?? []}
        loading={trustLoading}
        onConfirm={handleConfirmTrust}
        onCancel={handleCancelTrust}
      />
    </>
  );
};
