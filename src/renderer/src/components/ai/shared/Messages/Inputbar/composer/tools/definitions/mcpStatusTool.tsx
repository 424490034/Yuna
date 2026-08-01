// info MCP 状态工具定义
// info 显示 MCP 服务器运行状态，支持绑定切换和配置入口

import { useEffect, useMemo } from 'react';
import type { TFunction } from 'i18next';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import type { ComposerToolLauncher } from '../../toolLauncher';
import type { QuickPanelListItem } from '../../quickPanel/types';

// info MCP 状态启动器 ID
const MCP_STATUS_LAUNCHER_ID = 'mcp-status';

// info MCP 运行时状态标签键
const MCP_RUNTIME_STATUS_LABEL_KEYS: Record<string, string> = {
  connected: 'settings.mcp.runtimeStatus.connected',
  connecting: 'settings.mcp.runtimeStatus.connecting',
  disabled: 'settings.mcp.runtimeStatus.disabled',
  error: 'settings.mcp.runtimeStatus.error',
};

// info MCP 模式标签键
const MCP_MODE_LABEL_KEYS: Record<string, string> = {
  auto: 'library.config.tools.mode.auto.label',
  disabled: 'library.config.tools.mode.disabled.label',
  manual: 'library.config.tools.mode.manual.label',
};

// info MCP 服务器信息
// info TODO: 从 @shared/data/types/mcpServer 获取真实类型
interface McpServer {
  id: string;
  name: string;
  description?: string;
  isActive?: boolean;
}

// info MCP 运行时状态
interface McpRuntimeStatus {
  state: 'connected' | 'connecting' | 'disabled' | 'error';
}

// info 获取 MCP 状态标签
const getMcpStatusLabel = (t: TFunction, state: string): string => {
  const key = MCP_RUNTIME_STATUS_LABEL_KEYS[state] || state;
  return t(key, state);
};

// info 获取 MCP 模式标签
const getMcpModeLabel = (t: TFunction, mode: string): string => {
  const key = MCP_MODE_LABEL_KEYS[mode] || mode;
  return t(key, mode);
};

// info 创建空 MCP 状态项
const createEmptyMcpStatusItem = (label: string): QuickPanelListItem => {
  return {
    id: 'mcp-status-empty',
    label,
    icon: null,
    disabled: true,
  };
};

// info 创建 MCP 状态项
const createMcpStatusItem = (
  server: McpServer,
  status: McpRuntimeStatus | undefined,
  t: TFunction,
): QuickPanelListItem => {
  const state = server?.isActive ? (status?.state ?? 'connecting') : 'disabled';
  const description = getMcpStatusLabel(t, state);

  return {
    id: `mcp-status:${server.id}`,
    label: server.name,
    description,
    filterText: [server.name, server.description, description].filter(Boolean).join(' '),
    icon: null,
  };
};

// info 构建 MCP 状态项列表
const buildMcpStatusItems = (options: {
  canEditBindings?: boolean;
  mcpServers: McpServer[];
  mcpStatuses: Record<string, McpRuntimeStatus | undefined>;
  mode?: string;
  scope: 'chat' | 'agent';
  t: TFunction;
}): QuickPanelListItem[] => {
  const { canEditBindings: _canEditBindings, mcpServers, mcpStatuses, mode, scope, t } = options;

  if (scope === 'agent') {
    if (mcpServers.length === 0) {
      return [createEmptyMcpStatusItem(t('settings.quickPanel.mcp.agentEmpty', 'No MCP servers configured'))];
    }
    return mcpServers.map((server) => createMcpStatusItem(server, mcpStatuses[server.id], t));
  }

  if (mode === 'disabled') {
    return [createEmptyMcpStatusItem(t('settings.quickPanel.mcp.disabled', 'MCP is disabled'))];
  }

  if (mode === 'auto') {
    const activeServers = mcpServers.filter((server) => server.isActive);
    if (activeServers.length === 0) {
      return [createEmptyMcpStatusItem(t('settings.quickPanel.mcp.autoEmpty', 'No enabled MCP servers'))];
    }
    return activeServers.map((server) => createMcpStatusItem(server, mcpStatuses[server.id], t));
  }

  if (mcpServers.length === 0) {
    return [createEmptyMcpStatusItem(t('settings.quickPanel.mcp.assistantEmpty', 'No MCP servers configured'))];
  }
  return mcpServers.map((server) => createMcpStatusItem(server, mcpStatuses[server.id], t));
};

// info 创建 MCP 配置页脚项
const buildMcpConfigFooterItem = (
  t: TFunction,
): QuickPanelListItem => {
  return {
    id: 'mcp-status:open-config',
    label: t('settings.quickPanel.mcp.open_config', 'Configure MCP servers'),
    icon: null,
    fixedToBottom: true,
    // info TODO: 接入 openResourceEditDialog 打开资源编辑对话框
    action: () => {
      // info TODO: 打开 MCP 配置页面
    },
  };
};

// info 创建 MCP 状态启动器
const createMcpStatusLauncher = (
  items: QuickPanelListItem[],
  t: TFunction,
  mode?: string,
  editable = false,
): ComposerToolLauncher => {
  const modeLabel = mode ? getMcpModeLabel(t, mode) : undefined;
  const isDisabled = mode === 'disabled';

  return {
    id: MCP_STATUS_LAUNCHER_ID,
    kind: 'panel',
    sources: ['root-panel'],
    order: 50,
    label: 'MCP',
    description: isDisabled && modeLabel
      ? modeLabel
      : t('settings.quickPanel.mcp.description', 'View configured MCP server status'),
    icon: null,
    action: ({ quickPanel, parentPanel, queryAnchor, triggerInfo }) => {
      quickPanel.open({
        title: mode ? `MCP / ${getMcpModeLabel(t, mode)}` : 'MCP',
        list: items,
        symbol: 'mcp-status',
        parentPanel,
        queryAnchor,
        triggerInfo: triggerInfo ?? { type: 'button' },
        readOnly: !editable,
      });
    },
  };
};

// info MCP 状态运行时上下文类型
type McpStatusToolContext = ToolRenderContext<
  readonly [],
  readonly []
>;

// info MCP 状态运行时组件
// info TODO: 接入 useMcpServers / useMcpRuntimeStatusMap / useAgent / useAssistantMutationsById 等 hooks
const McpStatusToolRuntime = ({ context: _context }: { context: McpStatusToolContext }) => {
  const { launcher, scope, t } = _context;

  // info TODO: 通过 useMcpServers() 获取 MCP 服务器列表
  const mcpServers = useMemo<McpServer[]>(() => [], []);

  // info TODO: 通过 useMcpRuntimeStatusMap(mcpServers) 获取运行时状态
  const mcpStatuses = useMemo<Record<string, McpRuntimeStatus | undefined>>(() => ({}), []);

  // info TODO: 确定 MCP 模式
  const mode: string | undefined = scope === 'chat' ? 'auto' : undefined;
  const bindingPanelEditable = scope === 'agent' || mode === 'manual';
  const canEditBindings = scope === 'agent' || (scope === 'chat' && mode === 'manual');

  // info 构建 MCP 状态项列表
  const items = useMemo(() => {
    const statusItems = buildMcpStatusItems({
      canEditBindings,
      mcpServers,
      mcpStatuses,
      mode,
      scope: scope === 'agent' ? 'agent' : 'chat',
      t,
    });
    const footer = buildMcpConfigFooterItem(t);
    return [...statusItems, footer];
  }, [canEditBindings, mcpServers, mcpStatuses, mode, scope, t]);

  // info 创建 MCP 状态启动器
  const mcpStatusLauncher = useMemo(
    () => createMcpStatusLauncher(items, t, mode, bindingPanelEditable),
    [bindingPanelEditable, items, mode, t],
  );

  // info 注册 launcher
  useEffect(() => {
    return launcher.registerLaunchers([mcpStatusLauncher]);
  }, [launcher, mcpStatusLauncher]);

  return null;
};

// info MCP 状态工具定义
const mcpStatusTool = defineTool({
  key: 'mcp_status',
  label: 'MCP',

  visibleInScopes: ['chat', 'agent'],

  composer: {
    runtime: ({ context }) => {
      return <McpStatusToolRuntime context={context} />;
    },
  },
});

export default mcpStatusTool;