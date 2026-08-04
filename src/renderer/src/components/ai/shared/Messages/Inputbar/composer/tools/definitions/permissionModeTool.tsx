// info 权限模式工具定义
// info 允许用户在 Agent 会话中选择权限模式（默认/接受所有/计划模式/绕过权限）

import { useCallback, useEffect, useMemo } from 'react';
import { PERMISSION_MODE_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { getQuickPanelSearchAliases } from '../../quickPanel/searchAliases';
import { useAgent } from '../../adapter/useAgent';
import { useUpdateAgent } from '../../adapter/useUpdateAgent';

// info 权限模式卡片信息
// info 卡片数据来自 @/utils/agent/permissionMode
interface PermissionModeCard {
  mode: string;
  title: string;
  description: string;
  dangerous?: boolean;
}

const getPermissionModeCards = (): PermissionModeCard[] => {
  return [
    {
      mode: 'default',
      title: '默认',
      description: '每个操作都需要确认权限',
    },
    {
      mode: 'acceptEdits',
      title: '接受编辑',
      description: '自动接受文件编辑',
    },
    {
      mode: 'plan',
      title: '计划模式',
      description: '先计划，后执行',
    },
    {
      mode: 'bypassPermissions',
      title: '绕过权限',
      description: '允许所有操作无需确认',
      dangerous: true,
    },
  ];
};

// info 权限模式运行时上下文类型
type PermissionModeToolContext = ToolRenderContext<
  readonly [],
  readonly []
>;

// info 权限模式运行时组件
const PermissionModeToolRuntime = ({ context }: { context: PermissionModeToolContext }) => {
  const { launcher, session: _session } = context;

  const agentId = _session?.agentId ?? null;
  const { agent, isLoading: isAgentLoading } = useAgent(agentId);
  const { updateAgent, isLoading: isUpdateLoading } = useUpdateAgent();

  const currentMode = agent?.configuration?.permission_mode ?? 'default';

  const handleSelectMode = useCallback(
    async (nextMode: string) => {
      if (!agentId) return;
      await updateAgent({ agentId, permission_mode: nextMode });
    },
    [agentId, updateAgent],
  );

  const permissionModeCards = useMemo(() => getPermissionModeCards(), []);

  const isLoading = isAgentLoading || isUpdateLoading;

  const modeCard = permissionModeCards.find((card) => card.mode === currentMode);
  const tooltipTitle = modeCard?.title ?? '';

  // info 构建子菜单：每个权限模式卡片一个条目
  const modeSubmenu = useMemo(
    () =>
      permissionModeCards.map((card, index) => ({
        id: `permission-mode-${card.mode}`,
        kind: 'command' as const,
        sources: ['popover'] as const,
        order: 80 + index / 100,
        label: card.title,
        description: card.description,
        searchAliases: getQuickPanelSearchAliases(card.title, [
          card.title,
          card.description,
        ]),
        icon: null,
        active: card.mode === currentMode,
        disabled: isLoading,
        action: () => handleSelectMode(card.mode),
      })),
    [currentMode, handleSelectMode, isLoading, permissionModeCards],
  );

  // info 注册 launcher
  useEffect(() => {
    return launcher.registerLaunchers([
      {
        ...PERMISSION_MODE_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'],
        label: '权限模式',
        description: '',
        searchAliases: getQuickPanelSearchAliases('权限模式'),
        suffix: tooltipTitle,
        submenu: modeSubmenu,
      },
    ]);
  }, [currentMode, launcher, modeSubmenu, tooltipTitle]);

  return null;
};

// info 权限模式工具定义
const permissionModeTool = defineTool({
  key: 'permission_mode',
  label: PERMISSION_MODE_TOOLBAR_MANIFEST.label,

  visibleInScopes: PERMISSION_MODE_TOOLBAR_MANIFEST.visibleInScopes,

  composer: {
    runtime: ({ context }) => {
      return <PermissionModeToolRuntime context={context} />;
    },
  },
});

export default permissionModeTool;