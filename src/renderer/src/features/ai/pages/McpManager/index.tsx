// info MCP 管理器主页面
// info 管理 MCP Server 配置：添加、编辑、删除、连接/断开
import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { ReactSortable } from 'react-sortablejs';
import styled from 'styled-components';
import {
  Button,
  Empty,
  message,
  Tooltip,
  Tabs,
  Typography,
  Space,
  Input,
} from 'antd';
import {
  PlusOutlined,
  ReloadOutlined,
  ShareAltOutlined,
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
import { GlassCard } from '../../components/GlassCard';
import { AnimatedList } from '../../components/AnimatedList';
import type { FilterOption } from './components/FilterBar';
import { useYunaMcpSource } from './hooks/useYunaMcpSource';
import { useMcpReorderLegacy } from './hooks/useMcpReorderLegacy';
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
  align-items: center;
  justify-content: space-between;
  padding: 16px 32px;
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

// info 过滤栏内内容器
const FilterGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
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
  // info 协议安装预填充的 server 配置列表（由主进程 mcp:// URL 触发）
  const [protocolServers, setProtocolServers] = useState<
    Array<Record<string, unknown>> | null
  >(null);
  // info 核心通道：列表/状态/增删改启停走 yuna mcp:*（混合态，高级能力仍走旧路由）
  const {
    servers,
    runtimes,
    loading,
    error,
    busyServerIds,
    refresh,
    addServer,
    updateServer,
    removeServer,
    startServer,
    stopServer,
    restartServer,
  } = useYunaMcpSource();

  // info 表单弹窗状态
  const [editMode, setEditMode] = useState<McpEditMode>({ type: 'closed' });
  // info 表单提交中（防重复提交）
  const [submitting, setSubmitting] = useState(false);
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

          // info 新增走 yuna mcp:saveServer 通道
          const result = await addServer(params);
          if (result.ok) {
            successCount++;
          } else {
            failCount++;
          }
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
        // info 清空协议安装数据，避免重复安装
        setProtocolServers(null);
      }
    };

    void installProtocolServers();

    return () => {
      cancelled = true;
    };
    // info protocolServers 是触发源，addServer 为稳定引用
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [protocolServers]);

  // info 监听 MCP 协议安装事件（由主进程 mcpProtocolHandler 推送）
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      'mcp:protocol-install',
      (servers: unknown) => {
        if (Array.isArray(servers) && servers.length > 0) {
          setProtocolServers(servers as Array<Record<string, unknown>>);
          message.info(
            `检测到 MCP 协议安装链接，共 ${servers.length} 个服务器`,
          );
        }
      },
    );

    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, []);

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
      setSubmitting(true);
      try {
        // info 更新/新增统一走 yuna mcp:saveServer 通道
        const result = serverId
          ? await updateServer(serverId, values)
          : await addServer({ ...values, source: 'manual' });
        if (!result.ok) {
          message.error(result.error ?? (serverId ? '更新失败' : '添加失败'));
          return;
        }
        message.success(serverId ? '更新成功' : '添加成功');
        setEditMode({ type: 'closed' });
      } finally {
        setSubmitting(false);
      }
    },
    [addServer, updateServer],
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
      const result = await removeServer(serverId);
      if (result.ok) {
        message.success('已删除');
      } else {
        message.error(result.error ?? '删除失败');
      }
    },
    [removeServer, servers],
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
        const result = await stopServer(serverId);
        if (result.ok) {
          message.info('已断开');
        } else {
          message.error(result.error ?? '断开失败');
        }
      } else {
        const result = await startServer(serverId);
        if (result.ok) {
          message.success('已连接');
        } else {
          message.error(result.error ?? '连接失败');
        }
      }
    },
    [servers, startServer, stopServer],
  );

  // info 重启 server
  const handleRestart = useCallback(
    async (serverId: string) => {
      const result = await restartServer(serverId);
      if (result.ok) {
        message.success('重启成功');
      } else {
        message.error(result.error ?? '重启失败');
      }
    },
    [restartServer],
  );

  // info 混合态：yuna 无排序通道，排序继续走宿主旧路由
  const { reorderLoading, reorder } = useMcpReorderLegacy();
  const handleReorder = useCallback(
    async (newList: McpServerConfig[]) => {
      const orderedIds = newList.map((s) => s.id);
      const ok = await reorder(orderedIds);
      if (!ok) {
        message.error('排序失败');
        // info 失败时重新拉取恢复原始顺序
        void refresh();
      }
    },
    [reorder, refresh],
  );

  // info 刷新
  const handleRefresh = useCallback(() => {
    void refresh();
  }, [refresh]);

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
            <Empty
              description={
                error ? '加载失败，请点击刷新重试' : '无匹配 Server'
              }
            />
          </EmptyWrapper>
        );
      }
      const cards = serverList.map((server) => (
        <McpServerCard
          key={server.id}
          server={server}
          runtime={runtimes[server.id]}
          busyServerIds={busyServerIds}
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
      busyServerIds,
      error,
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
          <Tooltip title="MCP 工具默认共享给 OpenClaw 使用">
            <Button
              type="text"
              icon={<ShareAltOutlined />}
            />
          </Tooltip>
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

      {/* info 混合态：以下高级能力（详情/工具/资源/提示词/日志/信任/导入/内置设置/市场）仍走宿主旧路由 */}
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
          submitting={submitting}
          onClose={handleCloseModal}
          onSubmit={handleSubmit}
        />
      )}
    </Wrapper>
  );
};

export default McpManagerPage;
