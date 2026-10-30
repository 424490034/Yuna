/**
 * ChannelsSettings 渠道管理页
 * 以 bots.integrations 为唯一列表/状态/绑定源，保留宿主日志/表单/二维码能力
 */
import { useState, useCallback, useMemo } from 'react';
import { Spin, message } from 'antd';
import { Modal } from '../../../../components/Modal';
import { getAiWindowContainer } from '../../../../utils/windowContainer';
import { useChannels } from './hooks/useChannels';
import type { DeleteTarget } from './ChannelDetail';
import { ChannelsContentPanel } from './components/ChannelsContentPanel';
import { ChannelEditModal } from './components/ChannelEditModal';
import { ChannelLogModal } from './components/ChannelLogModal';
import { QRCodeModal } from './components/QRCodeModal';
import { LoadingContainer } from './styles';

/**
 * 渠道管理页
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
  /* 删除请求中 */
  const [deleting, setDeleting] = useState(false);
  /* 日志弹窗 */
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logChannelType, setLogChannelType] = useState('');
  const [logAccountId, setLogAccountId] = useState('');
  /* QR 扫码弹窗 */
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrChannelType, _setQrChannelType] = useState<'feishu' | 'wechat'>('feishu');

  /* 当前选中渠道分组 */
  const selectedGroup = useMemo(
    () => channelsApi.channels.find((group) => group.channelType === selectedType),
    [channelsApi.channels, selectedType],
  );

  /* 打开新增账号 */
  const handleAddAccount = useCallback((channelType: string) => {
    setEditChannelType(channelType);
    setEditAccountId(undefined);
    setIsEditMode(false);
    setEditModalOpen(true);
  }, []);

  /* 打开编辑账号 */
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
    setDeleting(true);
    try {
      const res = await channelsApi.deleteChannel({
        channelType: deleteTarget.channelType,
        accountId: deleteTarget.accountId,
      });
      if (res.success) {
        message.success(deleteTarget.accountId ? '账号已删除' : '渠道已删除');
        /* 若删除的是当前选中渠道整体，取消选中 */
        if (!deleteTarget.accountId && deleteTarget.channelType === selectedType) {
          setSelectedType('');
        }
      } else {
        message.error(res.error || '删除失败');
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, channelsApi, selectedType]);

  /* 绑定 Agent */
  const handleBindAgent = useCallback(
    async (channelType: string, accountId: string, agentId: string) => {
      const res = agentId
        ? await channelsApi.bindAgent({ agentId, channelType, accountId })
        : await channelsApi.clearBinding({ channelType, accountId });
      if (res.success) {
        message.success(agentId ? '绑定已更新' : '绑定已清除');
      } else {
        message.error(res.error || '绑定失败');
      }
    },
    [channelsApi],
  );

  /* 连接渠道 */
  const handleConnect = useCallback(
    async (channelType: string, accountId: string) => {
      const res = await channelsApi.connect({ channelType, accountId });
      if (res.success) {
        message.success('渠道已连接');
      } else {
        message.error(res.error || '连接失败');
      }
    },
    [channelsApi],
  );

  /* 断开渠道 */
  const handleDisconnect = useCallback(
    async (channelType: string, accountId: string) => {
      const res = await channelsApi.disconnect({ channelType, accountId });
      if (res.success) {
        message.success('渠道已断开');
      } else {
        message.error(res.error || '断开失败');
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

  /* 首次加载 */
  if (channelsApi.loading) {
    return (
      <LoadingContainer>
        <Spin size="large" />
      </LoadingContainer>
    );
  }

  return (
    <>
      <ChannelsContentPanel
        selectedType={selectedType}
        selectedGroup={selectedGroup}
        channels={channelsApi.channels}
        agents={channelsApi.agents}
        error={channelsApi.error}
        refreshing={channelsApi.refreshing}
        busyKeys={channelsApi.busyKeys}
        onSelectType={setSelectedType}
        onRefresh={channelsApi.refresh}
        onAddAccount={handleAddAccount}
        onEditAccount={handleEditAccount}
        onDelete={setDeleteTarget}
        onBindAgent={handleBindAgent}
        onConnect={handleConnect}
        onDisconnect={handleDisconnect}
        onViewLogs={handleViewLogs}
      />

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
        confirmLoading={deleting}
        okButtonProps={{ danger: true }}
        getContainer={() => getAiWindowContainer()}
      >
        <p>
          {deleteTarget?.accountId
            ? '确认要删除该账号？'
            : '确认要删除该渠道下的所有账号配置？'}
        </p>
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
    </>
  );
}
