// info MCP 状态工具定义
// info 显示 MCP 服务器运行状态，支持绑定切换和配置入口

import React, { useEffect, useMemo } from 'react';
import { Cable } from 'lucide-react';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import type { ComposerToolLauncher } from '../../toolLauncher';
import type { QuickPanelListItem } from '../../quickPanel/types';
import { useMcpServers } from '../../adapter/useMcpServers';
import { useMcpRuntimeStatusMap } from '../../adapter/useMcpRuntimeStatusMap';
import { usePreference } from '../../../../../../../../hooks/usePreference';
import type { McpServer } from '../../adapter/useMcpServers';
import type { McpRuntimeStatus } from '../../adapter/useMcpRuntimeStatusMap';

// info MCP 状态启动器 ID
const MCP_STATUS_LAUNCHER_ID = 'mcp-status';

// info 聊天默认 MCP 模式（与 MCP 面板 DEFAULT_MCP_MODE 一致）
const DEFAULT_MCP_MODE = 'auto';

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
): QuickPanelListItem => {
  const state = server?.isActive ? (status?.state ?? 'connecting') : 'disabled';
  const statusLabels: Record<string, string> = {
    connected: '已连接',
    connecting: '连接中',
    disabled: '已禁用',
    error: '错误',
  };
  const description = statusLabels[state] || state;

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
}): QuickPanelListItem[] => {
  const { canEditBindings: _canEditBindings, mcpServers, mcpStatuses, mode, scope } = options;

  if (scope === 'agent') {
    if (mcpServers.length === 0) {
      return [createEmptyMcpStatusItem('未配置 MCP 服务器')];
    }
    return mcpServers.map((server) => createMcpStatusItem(server, mcpStatuses[server.id]));
  }

  if (mode === 'disabled') {
    return [createEmptyMcpStatusItem('MCP 已禁用')];
  }

  if (mode === 'auto') {
    const activeServers = mcpServers.filter((server) => server.isActive);
    if (activeServers.length === 0) {
      return [createEmptyMcpStatusItem('未启用 MCP 服务器')];
    }
    return activeServers.map((server) => createMcpStatusItem(server, mcpStatuses[server.id]));
  }

  if (mcpServers.length === 0) {
    return [createEmptyMcpStatusItem('未配置 MCP 服务器')];
  }
  return mcpServers.map((server) => createMcpStatusItem(server, mcpStatuses[server.id]));
};

// info 创建 MCP 配置页脚项
const buildMcpConfigFooterItem = (): QuickPanelListItem => {
  return {
    id: 'mcp-status:open-config',
    label: '配置 MCP 服务器',
    icon: null,
    fixedToBottom: true,
    action: (options) => {
      // 关闭当前面板
      options.context.close();
      // 通过 CustomEvent 触发导航到 MCP 设置页
      window.dispatchEvent(new CustomEvent('navigate:system-settings', {
        detail: { tab: 'mcp' },
      }));
    },
  };
};

// info 创建 MCP 状态启动器
const createMcpStatusLauncher = (
  items: QuickPanelListItem[],
  mode?: string,
  editable = false,
): ComposerToolLauncher => {
  const modeLabels: Record<string, string> = {
    auto: '自动',
    disabled: '禁用',
    manual: '手动',
  };
  const modeLabel = mode ? modeLabels[mode] : undefined;
  const isDisabled = mode === 'disabled';

  return {
    id: MCP_STATUS_LAUNCHER_ID,
    kind: 'panel',
    sources: ['root-panel', 'popover'] as const,
    order: 50,
    label: 'MCP',
    description: isDisabled && modeLabel
      ? modeLabel
      : '查看已配置的 MCP 服务器状态',
    icon: React.createElement(Cable, { size: 18 }),
    action: ({ quickPanel, parentPanel, queryAnchor, triggerInfo }) => {
      quickPanel.open({
        title: mode ? `MCP / ${modeLabel}` : 'MCP',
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
const McpStatusToolRuntime = ({ context }: { context: McpStatusToolContext }) => {
  const { launcher, scope } = context;

  // 通过 useMcpServers() 获取 MCP 服务器列表
  const { mcpServers } = useMcpServers();

  // 通过 useMcpRuntimeStatusMap(mcpServers) 获取运行时状态
  const mcpStatuses = useMcpRuntimeStatusMap(mcpServers);

  // info MCP 运行模式配置（chat 作用域从持久化偏好读取，未配置时默认 auto）
  const [mcpMode] = usePreference<string>('mcpMode');

  // info 计算 MCP 模式：chat 使用配置值，其他作用域不展示模式
  const mode: string | undefined =
    scope === 'chat' ? (mcpMode ?? DEFAULT_MCP_MODE) : undefined;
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
    });
    const footer = buildMcpConfigFooterItem();
    return [...statusItems, footer];
  }, [canEditBindings, mcpServers, mcpStatuses, mode, scope]);

  // info 创建 MCP 状态启动器
  const mcpStatusLauncher = useMemo(
    () => createMcpStatusLauncher(items, mode, bindingPanelEditable),
    [bindingPanelEditable, items, mode],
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