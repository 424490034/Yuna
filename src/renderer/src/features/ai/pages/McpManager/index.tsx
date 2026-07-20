// info MCP 管理器主页面
// info 管理 MCP Server 配置：添加、编辑、删除、连接/断开
import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { ReactSortable } from 'react-sortablejs';
import styled from 'styled-components';
import {
  Button,
  Empty,
  message,
  Switch,
  Tooltip,
  Tabs,
  Typography,
  Space,
  Alert,
  Input,
} from 'antd';
import {
  PlusOutlined,
  ReloadOutlined,
  QuestionCircleOutlined,
  ImportOutlined,
  SettingOutlined,
  ShoppingCartOutlined,
} from '@ant-design/icons';
import { FontSize } from '../../../../styles/FontSize';
import { McpServerCard } from './components/McpServerCard';
import { McpServerFormModal } from './components/McpServerFormModal';
import { ImportConfigModal } from './components/ImportConfigModal';
import { McpServerDetailDrawer } from './components/McpServerDetailDrawer';
import { BuiltinSettingsModal } from './components/BuiltinSettingsModal';
import { BuiltinConfigDialog } from './components/BuiltinConfigDialog';
import { McpMarketModal } from './components/McpMarketModal';
import { FilterBar } from './components/FilterBar';
import { GlassCard } from '../ToolsManager/components/GlassCard';
import { AnimatedList } from '../ToolsManager/components/AnimatedList';
import type { FilterOption } from './components/FilterBar';
import {
  useMcpList,
  useMcpAddServer,
  useMcpUpdateServer,
  useMcpRemoveServer,
  useMcpConnect,
  useMcpDisconnect,
  useMcpRestart,
  useMcpReorderServers,
} from '../../../../apis/aiRuntime/mcp';
import type {
  McpServerConfig,
  CreateMcpServerParams,
} from '../../../../../../main/utils/aiRuntime/mcp/types';
import type { ItemInterface } from 'react-sortablejs';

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

// info 页面头部（玻璃态卡片包裹）
const Header = styled(GlassCard)`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 32px 16px;
  margin: 16px 32px 0;
  border-radius: 16px;
  flex-shrink: 0;
`;

// info 标题区
const TitleSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;
// info 服务器列表
const ServerList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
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

// info 搜索过滤栏容器（玻璃态卡片包裹）
const SearchFilterBar = styled(GlassCard)`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 32px;
  margin: 12px 32px 0;
  border-radius: 12px;
  flex-shrink: 0;
`;

// info 搜索框 — 允许更宽
const StyledSearch = styled(Input.Search)`
  max-width: 360px;
`;

// info 过滤栏内置容器
const FilterGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
`;

// info 共享提示容器（玻璃态卡片包裹）
const ShareAlertContainer = styled(GlassCard)`
  padding: 8px 32px;
  margin: 12px 32px 0;
  border-radius: 12px;
  flex-shrink: 0;
`;

// info Tabs 容器 — 确保内容区域可滚动
const TabsWrapper = styled.div`
  padding: 0 32px;
  flex: 1;
  min-height: 0;
  overflow: hidden;

  .ant-tabs {
    height: 100%;
  }

  .ant-tabs-body-holder {
    overflow: auto;
  }

  .ant-tabs-content {
    height: 100%;
  }

  .ant-tabs-tabpane {
    height: 100%;
    overflow-y: auto;
  }
`;

// info 透明背景 Alert，用于玻璃态容器内
const GlassAlert = styled(Alert)`
  background: transparent;
  border: none;
  padding: 4px 12px;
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

// info 协议安装 Props（由 ToolsManager 传入）
type McpManagerPageProps = {
  /** 协议安装预填充的 server 配置列表 */
  protocolServers?: Array<Record<string, unknown>> | null;
  /** 协议安装数据被消费后的回调 */
  onProtocolConsumed?: () => void;
};

// info MCP 管理器主页面组件
export const McpManagerPage: React.FC<McpManagerPageProps> = ({
  protocolServers,
  onProtocolConsumed,
}) => {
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
  const [configDialogState, setConfigDialogState] = useState<{
    open: boolean;
    builtinId: string;
  }>({
    open: false,
    builtinId: '',
  });
  // info 市场弹窗
  const [marketOpen, setMarketOpen] = useState(false);
  // info 当前正在连接的 serverId（用于控制按钮 loading 状态）
  const [connectingServerId, setConnectingServerId] = useState<string | null>(
    null,
  );
  // info 详情抽屉
  const [detailServer, setDetailServer] = useState<McpServerConfig | null>(
    null,
  );

  // info 处理协议安装预填充的 server 配置
  // info 收到 protocolServers 后逐个调用 addServer API 添加
  useEffect(() => {
    if (!protocolServers || protocolServers.length === 0) {
      return;
    }

    let cancelled = false;

    const installProtocolServers = async () => {
      let successCount = 0;
      let failCount = 0;

      for (const raw of protocolServers) {
        if (cancelled) {
          break;
        }

        try {
          // info 从协议数据提取 server 名称
          const name = String(raw.name ?? 'imported-server');

          // info 判断传输类型并构建参数
          const hasCommand = Boolean(raw.command);
          const hasBaseUrl = Boolean(raw.baseUrl || raw.url);

          const params: CreateMcpServerParams = {
            name,
            transport: (raw.transport as CreateMcpServerParams['transport']) ??
              (hasCommand ? 'stdio' : hasBaseUrl ? 'streamableHttp' : 'stdio'),
            command: raw.command ? String(raw.command) : undefined,
            args: Array.isArray(raw.args)
              ? raw.args.map(String)
              : undefined,
            env:
              raw.env && typeof raw.env === 'object'
                ? Object.entries(raw.env).reduce<Record<string, string>>(
                    (acc, [k, v]) => {
                      acc[k] = String(v);
                      return acc;
                    },
                    {},
                  )
                : undefined,
            baseUrl: raw.baseUrl
              ? String(raw.baseUrl)
              : raw.url
                ? String(raw.url)
                : undefined,
            headers:
              raw.headers && typeof raw.headers === 'object'
                ? Object.entries(raw.headers).reduce<Record<string, string>>(
                    (acc, [k, v]) => {
                      acc[k] = String(v);
                      return acc;
                    },
                    {},
                  )
                : undefined,
            autoStart: false,
            autoApproveTools: [],
            disabledTools: [],
            disabledAutoApproveTools: [],
            isTrusted: false,
            sortOrder: 0,
            isActive: false,
            shareWithOpenclaw: false,
            source: 'protocol',
          };

          await addServer({ data: params });
          successCount++;
        } catch (err) {
          failCount++;
          // info 记录失败但不中断后续安装
          console.warn('[McpManager] 协议安装失败:', err);
        }
      }

      if (!cancelled) {
        if (successCount > 0) {
          message.success(`协议安装完成: ${successCount} 个成功`);
        }
        if (failCount > 0) {
          message.error(`${failCount} 个安装失败`);
        }
        // info 刷新列表
        listRefresh();
        // info 通知父组件已消费
        onProtocolConsumed?.();
      }
    };

    void installProtocolServers();

    return () => {
      cancelled = true;
    };
    // info protocolServers 是触发源,addServer/listRefresh/onProtocolConsumed 为稳定引用
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [protocolServers]);

  // info 提取数据
  const data = listResult?.data?.data;
  // info servers 用 useMemo 稳定引用,避免作为 useCallback 依赖时频繁变化
  const servers = useMemo(() => data?.servers ?? [], [data]);
  const runtimes = useMemo(() => data?.runtimes ?? {}, [data?.runtimes]);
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
        setConnectingServerId(serverId);
        try {
          const resp = await connectServer({ data: { serverId } });
          const info = resp?.data?.data;
          if (info?.status === 'pending-trust') {
            message.info('请先确认信任后再连接');
          } else if (info?.status === 'connected') {
            message.success('已连接');
          } else if (info?.status === 'error') {
            message.error(info.error || '连接失败，请检查配置');
          } else {
            message.info(`连接状态: ${info?.status || '未知'}`);
          }
        } catch (err) {
          message.error(
            `连接失败: ${err instanceof Error ? err.message : String(err)}`,
          );
        } finally {
          setConnectingServerId(null);
        }
      }
      listRefresh();
    },
    [connectServer, disconnectServer, listRefresh, servers],
  );

  // info 重启 server
  const handleRestart = useCallback(
    async (serverId: string) => {
      setConnectingServerId(serverId);
      try {
        await restartServer({ data: { serverId } });
        message.success('重启成功');
        listRefresh();
      } catch (err) {
        message.error(`重启失败: ${String(err)}`);
      } finally {
        setConnectingServerId(null);
      }
    },
    [restartServer, listRefresh],
  );

  // info 拖拽排序
  const [, reorderServers] = useMcpReorderServers();
  const [reorderLoading, setReorderLoading] = useState(false);
  const handleReorder = useCallback(
    async (newList: McpServerConfig[]) => {
      const orderedIds = newList.map((s) => s.id);
      setReorderLoading(true);
      try {
        await reorderServers({ data: { orderedIds } });
      } catch (err) {
        message.error(`排序失败: ${String(err)}`);
        listRefresh(); // info 失败时刷新恢复原始顺序
      } finally {
        setReorderLoading(false);
      }
    },
    [reorderServers, listRefresh],
  );

  // info 刷新
  const handleRefresh = useCallback(() => {
    listRefresh();
  }, [listRefresh]);

  // info 搜索与过滤
  const [searchKeyword, setSearchKeyword] = useState('');
  const [filterValues, setFilterValues] = useState<
    Record<string, string | undefined>
  >({});

  // info 过滤选项
  const filterOptions: FilterOption[] = useMemo(
    () => [
      {
        key: 'status',
        label: '状态',
        options: [
          { value: 'connected', label: '已连接' },
          { value: 'disconnected', label: '未连接' },
          { value: 'error', label: '错误' },
          { value: 'pending-trust', label: '待信任' },
        ],
      },
      {
        key: 'transport',
        label: '传输',
        options: [
          { value: 'stdio', label: 'STDIO' },
          { value: 'sse', label: 'SSE' },
          { value: 'streamableHttp', label: 'Streamable HTTP' },
          { value: 'inMemory', label: 'InMemory' },
        ],
      },
    ],
    [],
  );

  const handleFilterChange = useCallback(
    (key: string, value: string | undefined) => {
      setFilterValues((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  // info 过滤后的 server 列表
  const filteredServers = useMemo(() => {
    let result = servers;

    // info 搜索过滤
    const keyword = searchKeyword.trim().toLowerCase();
    if (keyword) {
      result = result.filter(
        (s) =>
          s.name.toLowerCase().includes(keyword) ||
          s.id.toLowerCase().includes(keyword),
      );
    }

    // info 状态过滤
    const statusFilter = filterValues.status;
    if (statusFilter) {
      result = result.filter((s) => {
        const runtime = runtimes[s.id];
        return runtime?.status === statusFilter;
      });
    }

    // info 传输类型过滤
    const transportFilter = filterValues.transport;
    if (transportFilter) {
      result = result.filter((s) => s.transport === transportFilter);
    }

    return result;
  }, [servers, searchKeyword, filterValues, runtimes]);

  // info 分离用户 server 和内置 server
  const userServers = useMemo(
    () => filteredServers.filter((s) => !s.isBuiltin),
    [filteredServers],
  );
  const builtinServers = useMemo(
    () => filteredServers.filter((s) => s.isBuiltin),
    [filteredServers],
  );

  // info 渲染 server 列表
  const renderServerList = useCallback(
    (serverList: McpServerConfig[], draggable = false) => {
      if (serverList.length === 0) {
        return (
          <EmptyWrapper>
            <Empty description="无匹配 Server" />
          </EmptyWrapper>
        );
      }
      const cards = serverList.map((server) => (
        <McpServerCard
          key={server.id}
          server={server}
          runtime={runtimes[server.id]}
          connectingServerId={connectingServerId}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onToggleConnect={handleToggleConnect}
          onShowDetail={handleShowDetail}
          onRestart={handleRestart}
          needsConfig={
            server.isBuiltin && server.builtinId
              ? BUILTIN_NEEDS_CONFIG.has(server.builtinId)
              : false
          }
          onConfig={handleOpenConfig}
        />
      ));

      if (draggable) {
        return (
          <ReactSortable
            list={serverList as unknown as ItemInterface[]}
            setList={(newList) => {
              handleReorder(newList as McpServerConfig[]);
            }}
            animation={200}
            handle=".mcp-card-drag-handle"
            ghostClass="mcp-card-ghost"
            disabled={reorderLoading}
          >
            {cards}
          </ReactSortable>
        );
      }

      return (
        <ServerList>
          <AnimatedList className="mcp-server-animated-list">
            {cards}
          </AnimatedList>
        </ServerList>
      );
    },
    [
      runtimes,
      connectingServerId,
      handleEdit,
      handleDelete,
      handleToggleConnect,
      handleShowDetail,
      handleRestart,
      handleOpenConfig,
      handleReorder,
      reorderLoading,
    ],
  );

  return (
    <Wrapper>
      {/* 页面头部 */}
      <Header disableHover>
        <TitleSection>
          <Typography.Title level={4} style={{ margin: 0 }}>
            MCP
          </Typography.Title>
          <Typography.Text
            type="secondary"
            style={{ fontSize: FontSize.Medium }}
          >
            管理 Model Context Protocol 服务器
          </Typography.Text>
        </TitleSection>
        <Space wrap>
          <Button
            icon={<ReloadOutlined spin={loading} />}
            onClick={handleRefresh}
          >
            刷新
          </Button>
          <Button
            icon={<SettingOutlined />}
            onClick={handleOpenBuiltinSettings}
          >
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
        </Space>
      </Header>

      {/* OpenClaw 共享提示 */}
      <ShareAlertContainer disableHover>
        <GlassAlert
          type="info"
          showIcon
          closable={false}
          banner
          message={
            <Space size={4}>
              <span>共享给 OpenClaw</span>
              <Tooltip title="开启后 MCP 工具将对 OpenClaw 可见">
                <QuestionCircleOutlined
                  style={{ cursor: 'help', fontSize: 13 }}
                />
              </Tooltip>
              <Switch defaultChecked disabled size="small" />
            </Space>
          }
        />
      </ShareAlertContainer>

      {/* 搜索与过滤 */}
      <SearchFilterBar disableHover>
        <StyledSearch
          allowClear
          placeholder="搜索 Server 名称或 ID..."
          value={searchKeyword}
          onChange={(e) => setSearchKeyword(e.target.value)}
          onSearch={(val) => setSearchKeyword(val)}
        />
        <FilterGroup>
          <FilterBar
            filters={filterOptions}
            values={filterValues}
            onChange={handleFilterChange}
          />
        </FilterGroup>
      </SearchFilterBar>

      {/* Tab 分区：用户 Server / 内置 Server */}
      <TabsWrapper>
        <Tabs
          items={[
            {
              key: 'user',
              label: `用户 Server (${userServers.length})`,
              children: renderServerList(userServers, true),
            },
            {
              key: 'builtin',
              label: `内置 Server (${builtinServers.length})`,
              children: renderServerList(builtinServers),
            },
          ]}
        />
      </TabsWrapper>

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
