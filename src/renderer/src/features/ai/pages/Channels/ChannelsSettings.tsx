/**
 * ChannelsSettings 渠道设置主页面
 * 左侧菜单 + 右侧详情布局，支持 6 种渠道完整管理
 */
import { useState, useCallback, useEffect, useMemo } from 'react';
import { Button, Spin, message } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { Modal } from '../../../../components/Modal';
import { useChannels } from './hooks/useChannels';
import { ChannelDetail, type DeleteTarget } from './ChannelDetail';
import { ChannelEditModal } from './components/ChannelEditModal';
import { ChannelLogModal } from './components/ChannelLogModal';
import { QRCodeModal } from './components/QRCodeModal';
import { AVAILABLE_CHANNELS, getStatusColor } from './channelTypes';
import {
  ChannelsLayout,
  Sidebar,
  SidebarTitle,
  ChannelMenuItem,
  MenuIcon,
  MenuName,
  MenuStatusDot,
  ContentArea,
  Header,
  HeaderTitle,
  Actions,
  EmptyState,
  LoadingContainer,
} from './styles';

/**
 * 渠道设置主页面
 */
export function ChannelsSettings() {
  const channelsApi = useChannels();

  /* 选中的渠道类型 */
  const [selectedType, setSelectedType] = useState<string>('');
  /* 编辑弹窗状态 */
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editChannelType, setEditChannelType] = useState('');
  const [editAccountId, setEditAccountId] = useState<string | undefined>();
  const [isEditMode, setIsEditMode] = useState(false);
  /* 删除确认 */
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  /* 日志弹窗 */
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logChannelType, setLogChannelType] = useState('');
  const [logAccountId, setLogAccountId] = useState('');
  /* QR 扫码弹窗 */
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrChannelType, _setQrChannelType] = useState<'feishu' | 'wechat'>('feishu');
  /* 加载中操作标识 */
  const [loadingAction, setLoadingAction] = useState<string>('');

  /* 初始化加载 */
  useEffect(() => {
    channelsApi.refresh();
  }, [channelsApi]);

  /* 监听 IPC 状态变更事件，自动刷新 */
  useEffect(() => {
    const cleanupStatus = window.electron?.ipcRenderer.on('channel.status_changed' as unknown as 'connect' | 'disconnect', () => {
      channelsApi.refresh();
    });
    const cleanupConfig = window.electron?.ipcRenderer.on('channel.config_changed' as unknown as 'connect' | 'disconnect', () => {
      channelsApi.refresh();
    });
    return () => {
      cleanupStatus?.();
      cleanupConfig?.();
    };
  }, [channelsApi]);

  /* 从渠道分组中提取所有已配置的渠道类型 */
  const configuredTypes = useMemo(
    () => new Set(channelsApi.channels.map((g) => g.channelType)),
    [channelsApi.channels],
  );

  /* 获取选中渠道的分组数据 */
  const selectedGroup = useMemo(
    () => channelsApi.channels.find((g) => g.channelType === selectedType),
    [channelsApi.channels, selectedType],
  );

  /* 获取渠道整体的状态颜色 */
  const getGroupStatusColor = useCallback((type: string): string => {
    const group = channelsApi.channels.find((g) => g.channelType === type);
    return getStatusColor(group?.status || 'disconnected');
  }, [channelsApi.channels]);

  /* 打开新增配置弹窗 */
  const handleAddAccount = useCallback((channelType: string) => {
    setEditChannelType(channelType);
    setEditAccountId(undefined);
    setIsEditMode(false);
    setEditModalOpen(true);
  }, []);

  /* 打开编辑配置弹窗 */
  const handleEditAccount = useCallback((channelType: string, accountId: string) => {
    setEditChannelType(channelType);
    setEditAccountId(accountId);
    setIsEditMode(true);
    setEditModalOpen(true);
  }, []);

  /* 保存成功回调 */
  const handleSaved = useCallback(() => {
    channelsApi.refresh();
  }, [channelsApi]);

  /* 删除渠道/账号 */
  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;

    try {
      const res = await channelsApi.deleteChannel({
        channelType: deleteTarget.channelType,
        accountId: deleteTarget.accountId,
      });
      if (res.success) {
        message.success(deleteTarget.accountId ? '账号已删除' : '渠道已删除');
        channelsApi.refresh();
        /* 如果删除了当前选中的渠道，清空选中 */
        if (!deleteTarget.accountId && deleteTarget.channelType === selectedType) {
          setSelectedType('');
        }
      } else {
        message.error(res.error || '删除失败');
      }
    } catch {
      message.error('删除失败');
    } finally {
      setDeleteTarget(null);
    }
  }, [deleteTarget, channelsApi, selectedType]);

  /* 绑定 Agent */
  const handleBindAgent = useCallback(
    async (channelType: string, accountId: string, agentId: string) => {
      try {
        if (!agentId) {
          await channelsApi.clearBinding({ channelType, accountId });
        } else {
          await channelsApi.bindAgent({ agentId, channelType, accountId });
        }
        message.success('绑定已更新');
        channelsApi.refresh();
      } catch {
        message.error('绑定失败');
      }
    },
    [channelsApi],
  );

  /* 连接渠道 */
  const handleConnect = useCallback(
    async (channelType: string, accountId: string) => {
      const actionKey = `${channelType}:${accountId}`;
      setLoadingAction(actionKey);
      try {
        const res = await channelsApi.connect({ channelType, accountId });
        if (res.success) {
          message.success('渠道已连接');
          channelsApi.refresh();
        } else {
          message.error(res.error || '连接失败');
        }
      } catch {
        message.error('连接失败');
      } finally {
        setLoadingAction('');
      }
    },
    [channelsApi],
  );

  /* 断开渠道 */
  const handleDisconnect = useCallback(
    async (channelType: string, accountId: string) => {
      const actionKey = `${channelType}:${accountId}`;
      setLoadingAction(actionKey);
      try {
        const res = await channelsApi.disconnect({ channelType, accountId });
        if (res.success) {
          message.success('渠道已断开');
          channelsApi.refresh();
        } else {
          message.error(res.error || '断开失败');
        }
      } catch {
        message.error('断开失败');
      } finally {
        setLoadingAction('');
      }
    },
    [channelsApi],
  );

  /* 查看日志 */
  const handleViewLogs = useCallback((channelType: string, accountId: string) => {
    setLogChannelType(channelType);
    setLogAccountId(accountId);
    setLogModalOpen(true);
  }, []);

  /* 加载中 */
  if (channelsApi.loading) {
    return (
      <LoadingContainer>
        <Spin size="large" />
      </LoadingContainer>
    );
  }

  return (
    <ChannelsLayout>
      {/* 左侧菜单 */}
      <Sidebar>
        <SidebarTitle>渠道列表</SidebarTitle>
        {AVAILABLE_CHANNELS.map((channel) => {
          const isConfigured = configuredTypes.has(channel.type);
          const statusColor = getGroupStatusColor(channel.type);
          return (
            <ChannelMenuItem
              key={channel.type}
              $active={selectedType === channel.type}
              onClick={() => setSelectedType(channel.type)}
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
              ? AVAILABLE_CHANNELS.find((c) => c.type === selectedType)?.name || '渠道管理'
              : '渠道管理'}
          </HeaderTitle>
          <Actions>
            <Button
              icon={<ReloadOutlined />}
              onClick={() => channelsApi.refresh()}
            >
              刷新
            </Button>
          </Actions>
        </Header>

        {selectedGroup ? (
          <ChannelDetail
            group={selectedGroup}
            agents={channelsApi.agents}
            onAddAccount={handleAddAccount}
            onEditAccount={handleEditAccount}
            onDelete={setDeleteTarget}
            onBindAgent={handleBindAgent}
            onConnect={handleConnect}
            onDisconnect={handleDisconnect}
            onViewLogs={handleViewLogs}
            loadingAction={loadingAction}
          />
        ) : selectedType ? (
          /* 渠道已选但未配置，显示空状态 */
          <EmptyState>
            <p>该渠道尚未配置</p>
            <Button
              type="primary"
              style={{ marginTop: 16 }}
              onClick={() => handleAddAccount(selectedType)}
            >
              立即配置
            </Button>
          </EmptyState>
        ) : (
          <EmptyState>
            <p>请从左侧选择一个渠道</p>
          </EmptyState>
        )}
      </ContentArea>

      {/* 编辑弹窗 */}
      <ChannelEditModal
        open={editModalOpen}
        channelType={editChannelType}
        accountId={editAccountId}
        isEdit={isEditMode}
        channelsApi={channelsApi}
        onClose={() => setEditModalOpen(false)}
        onSaved={handleSaved}
      />

      {/* 删除确认弹窗 */}
      <Modal
        title="确认删除"
        open={!!deleteTarget}
        onOk={() => { void handleDelete(); }}
        onCancel={() => setDeleteTarget(null)}
        okText="删除"
        cancelText="取消"
        okButtonProps={{ danger: true }}
      >
        <div style={{ width: '100%' }}>
          <p>
            {deleteTarget?.accountId
              ? '确定要删除这个账号吗？'
              : '确定要删除这个渠道吗？所有账号配置都将被删除。'}
          </p>
        </div>
      </Modal>

      {/* 日志弹窗 */}
      <ChannelLogModal
        open={logModalOpen}
        channelType={logChannelType}
        accountId={logAccountId}
        onClose={() => setLogModalOpen(false)}
      />

      {/* QR 扫码弹窗 */}
      <QRCodeModal
        open={qrModalOpen}
        channelType={qrChannelType}
        onClose={() => setQrModalOpen(false)}
        onCredentials={(_credentials) => {
          message.success('扫码登录成功');
          setQrModalOpen(false);
        }}
      />
    </ChannelsLayout>
  );
}