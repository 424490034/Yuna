// info MCP 管理器主页面
// info 管理 MCP Server 配置：添加、编辑、删除、连接/断开
import React, { useState, useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Button, Empty, message, Switch, Tooltip } from 'antd';
import { PlusOutlined, ReloadOutlined, QuestionCircleOutlined, ImportOutlined, SettingOutlined, ShoppingCartOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { McpServerCard } from './components/McpServerCard';
import { McpServerFormModal } from './components/McpServerFormModal';
import { ImportConfigModal } from './components/ImportConfigModal';
import { McpServerDetailDrawer } from './components/McpServerDetailDrawer';
import { BuiltinSettingsModal } from './components/BuiltinSettingsModal';
import { BuiltinConfigDialog } from './components/BuiltinConfigDialog';
import { McpMarketModal } from './components/McpMarketModal';
import {
  useMcpList,
  useMcpAddServer,
  useMcpUpdateServer,
  useMcpRemoveServer,
  useMcpConnect,
  useMcpDisconnect,
  useMcpRestart,
} from '../../../../apis/aiRuntime/mcp';
import type {
  McpServerConfig,
  CreateMcpServerParams,
} from '../../../../../../main/utils/aiRuntime/mcp/types';

// info 主容器
const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  position: relative;
  z-index: 5;
  overflow: hidden;
`;

// info 页面头部
const Header = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 32px 16px;
  flex-shrink: 0;
`;

// info 标题区
const TitleSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// info 主标题
const Title = styled.h1`
  font-size: ${FontSize.XXXXLarge};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
  margin: 0;
  line-height: 1.3;
`;

// info 副标题
const Subtitle = styled.p`
  font-size: ${FontSize.Medium};
  color: ${Color.TextSecondary};
  margin: 0;
`;

// info 操作区
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

// info OpenClaw 共享开关卡片
const ShareCard = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 32px;
  margin: 0 32px;
  border-radius: 12px;
  border: 1px solid ${Color.BorderColorTwo};
  background: rgba(255, 255, 255, 0.5);
  backdrop-filter: blur(10px);
  flex-shrink: 0;
`;

// info 共享信息
const ShareInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 共享标签
const ShareLabel = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
`;

// info 共享描述
const ShareDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  margin-left: 4px;
`;

// info 服务器列表
const ServerList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 32px 24px;
  flex: 1;
  overflow-y: auto;
  min-height: 0;
`;

// info 空状态容器
const EmptyWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 32px;
  flex: 1;
`;

// info MCP Server 编辑模式
type McpEditMode =
  | { type: 'closed' }
  | { type: 'add' }
  | { type: 'edit'; server: McpServerConfig };

// info 需要 API Key 配置的内置 server builtinId 列表
const BUILTIN_NEEDS_CONFIG = new Set([
  'builtin.brave-search',
  'builtin.dify-knowledge',
  'builtin.didi-mcp',
  'builtin.memory',
]);

// info MCP 管理器主页面组件
export const McpManagerPage: React.FC = () => {
  // info API hooks
  const [listResult, listRefresh] = useMcpList();
  const [, addServer] = useMcpAddServer();
  const [, updateServer] = useMcpUpdateServer();
  const [, removeServer] = useMcpRemoveServer();
  const [, connectServer] = useMcpConnect();
  const [, disconnectServer] = useMcpDisconnect();
  const [, restartServer] = useMcpRestart();

  // info 表单弹窗状态
  const [editMode, setEditMode] = useState<McpEditMode>({ type: 'closed' });
  // info 导入配置弹窗
  const [importModalOpen, setImportModalOpen] = useState(false);
  // info 内置设置弹窗
  const [builtinSettingsOpen, setBuiltinSettingsOpen] = useState(false);
  // info 内置 server 独立配置弹窗
  const [configDialogState, setConfigDialogState] = useState<{ open: boolean; builtinId: string }>({
    open: false,
    builtinId: '',
  });
  // info 市场弹窗
  const [marketOpen, setMarketOpen] = useState(false);
  // info 详情抽屉
  const [detailServer, setDetailServer] = useState<McpServerConfig | null>(null);

  // info 提取数据
  const data = listResult?.data?.data;
  // info servers 用 useMemo 稳定引用,避免作为 useCallback 依赖时频繁变化
  const servers = useMemo(() => data?.servers ?? [], [data]);
  const runtimes = data?.runtimes ?? {};
  const loading = !listResult || (listResult.loading ?? false);

  // info 添加
  const handleAdd = useCallback(() => {
    setEditMode({ type: 'add' });
  }, []);

  // info 查看详情
  const handleShowDetail = useCallback((server: McpServerConfig) => {
    setDetailServer(server);
  }, []);

  // info 打开导入配置弹窗
  const handleOpenImport = useCallback(() => {
    setImportModalOpen(true);
  }, []);

  // info 打开内置 server 设置弹窗
  const handleOpenBuiltinSettings = useCallback(() => {
    setBuiltinSettingsOpen(true);
  }, []);

  // info 打开内置 server 独立配置弹窗
  const handleOpenConfig = useCallback((builtinId: string) => {
    setConfigDialogState({ open: true, builtinId });
  }, []);

  // info 关闭内置 server 配置弹窗
  const handleCloseConfig = useCallback(() => {
    setConfigDialogState((prev) => ({ ...prev, open: false }));
  }, []);

  // info 打开市场弹窗
  const handleOpenMarket = useCallback(() => {
    setMarketOpen(true);
  }, []);

  // info 编辑
  const handleEdit = useCallback((server: McpServerConfig) => {
    // info 内置 server 纵深防御:禁止编辑
    if (server.isBuiltin) {
      message.warning('内置 server 不可编辑');
      return;
    }
    setEditMode({ type: 'edit', server });
  }, []);

  // info 关闭弹窗
  const handleCloseModal = useCallback(() => {
    setEditMode({ type: 'closed' });
  }, []);

  // info 提交表单
  const handleSubmit = useCallback(
    async (values: CreateMcpServerParams, serverId?: string) => {
      if (serverId) {
        await updateServer({ data: { serverId, patch: values } });
        message.success('更新成功');
      } else {
        // info 手动添加的 server 标记 source 为 manual
        await addServer({ data: { ...values, source: 'manual' } });
        message.success('添加成功');
      }
      listRefresh();
      setEditMode({ type: 'closed' });
    },
    [addServer, updateServer, listRefresh],
  );

  // info 删除
  const handleDelete = useCallback(
    async (serverId: string) => {
      // info 内置 server 纵深防御:禁止删除
      const target = servers.find((s) => s.id === serverId);
      if (target?.isBuiltin) {
        message.warning('内置 server 不可删除');
        return;
      }
      await removeServer({ data: { serverId } });
      message.success('已删除');
      listRefresh();
    },
    [removeServer, listRefresh, servers],
  );

  // info 连接/断开切换
  const handleToggleConnect = useCallback(
    async (serverId: string, currentStatus: string) => {
      // info 内置 server 纵深防御:禁止手动启停
      const target = servers.find((s) => s.id === serverId);
      if (target?.isBuiltin) {
        message.warning('内置 server 不可手动启停');
        return;
      }
      if (currentStatus === 'connected') {
        await disconnectServer({ data: { serverId } });
        message.info('已断开');
      } else {
        await connectServer({ data: { serverId } });
        message.success('已连接');
      }
      listRefresh();
    },
    [connectServer, disconnectServer, listRefresh, servers],
  );

  // info 重启 server
  const handleRestart = useCallback(
    async (serverId: string) => {
      try {
        await restartServer({ data: { serverId } });
        message.success('重启成功');
        listRefresh();
      } catch (err) {
        message.error(`重启失败: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [restartServer, listRefresh],
  );

  // info 刷新
  const handleRefresh = useCallback(() => {
    listRefresh();
  }, [listRefresh]);

  return (
    <Wrapper>
      {/* 页面头部 */}
      <Header>
        <TitleSection>
          <Title>MCP</Title>
          <Subtitle>管理 Model Context Protocol 服务器</Subtitle>
        </TitleSection>
        <Actions>
          <Button icon={<ReloadOutlined spin={loading} />} onClick={handleRefresh}>
            刷新
          </Button>
          <Button icon={<SettingOutlined />} onClick={handleOpenBuiltinSettings}>
            内置设置
          </Button>
          <Button icon={<ImportOutlined />} onClick={handleOpenImport}>
            导入配置
          </Button>
          <Button icon={<ShoppingCartOutlined />} onClick={handleOpenMarket}>
            市场
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
            添加 Server
          </Button>
        </Actions>
      </Header>

      {/* OpenClaw 共享提示 */}
      <ShareCard>
        <ShareInfo>
          <ShareLabel>
            🔗 共享给 OpenClaw
            <Tooltip title="开启后 MCP 工具将对 OpenClaw 可见">
              <QuestionCircleOutlined
                style={{ marginLeft: 6, fontSize: 14, color: Color.TextDesc, cursor: 'help' }}
              />
            </Tooltip>
          </ShareLabel>
          <ShareDesc>
            通过 MCP 绑定的工具默认共享给 OpenClaw 使用
          </ShareDesc>
        </ShareInfo>
        <Switch defaultChecked disabled />
      </ShareCard>

      {/* 服务器列表 */}
      {loading ? (
        <EmptyWrapper>
          <Empty description="加载中..." />
        </EmptyWrapper>
      ) : servers.length === 0 ? (
        <EmptyWrapper>
          <Empty description="暂无 MCP Server，点击「添加 Server」开始配置" />
        </EmptyWrapper>
      ) : (
        <ServerList>
          {servers.map((server) => (
            <McpServerCard
              key={server.id}
              server={server}
              runtime={runtimes[server.id]}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onToggleConnect={handleToggleConnect}
              onShowDetail={handleShowDetail}
              onRestart={handleRestart}
              needsConfig={server.isBuiltin && server.builtinId ? BUILTIN_NEEDS_CONFIG.has(server.builtinId) : false}
              onConfig={handleOpenConfig}
            />
          ))}
        </ServerList>
      )}

      {/* 详情抽屉 */}
      <McpServerDetailDrawer
        server={detailServer}
        runtime={detailServer ? runtimes[detailServer.id] : null}
        open={!!detailServer}
        onClose={() => setDetailServer(null)}
      />

      {/* 导入配置弹窗 */}
      <ImportConfigModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onRefresh={handleRefresh}
      />

      {/* 内置 server 设置弹窗 */}
      <BuiltinSettingsModal
        open={builtinSettingsOpen}
        onClose={() => setBuiltinSettingsOpen(false)}
      />

      {/* 内置 server 独立配置弹窗 */}
      <BuiltinConfigDialog
        open={configDialogState.open}
        builtinId={configDialogState.builtinId}
        onClose={handleCloseConfig}
        onSaved={handleRefresh}
      />

      {/* MCP 市场弹窗 */}
      <McpMarketModal
        open={marketOpen}
        onClose={() => setMarketOpen(false)}
        onRefresh={handleRefresh}
      />

      {/* 添加/编辑弹窗 */}
      {editMode.type !== 'closed' && (
        <McpServerFormModal
          open={true}
          editServer={editMode.type === 'edit' ? editMode.server : undefined}
          onClose={handleCloseModal}
          onSubmit={handleSubmit}
        />
      )}
    </Wrapper>
  );
};

export default McpManagerPage;
