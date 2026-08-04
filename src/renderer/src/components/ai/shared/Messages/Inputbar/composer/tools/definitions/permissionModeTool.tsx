// info 权限模式工具定义
// info 允许用户在 Agent 会话中选择权限模式（默认/接受所有/计划模式/绕过权限）

import { useCallback, useEffect, useMemo } from 'react';
import { PERMISSION_MODE_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { getQuickPanelSearchAliases } from '../../quickPanel/searchAliases';

// info 权限模式卡片信息
// info TODO: 从 @/utils/agent 的 permissionModeCards 获取真实卡片数据
interface PermissionModeCard {
  mode: string;
  title: string;
  description: string;
  dangerous?: boolean;
}

const getPermissionModeCards = (): PermissionModeCard[] => {
  // info TODO: 接入真实的权限模式卡片列表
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
// info TODO: 接入 useAgent / useUpdateAgent hooks 来读取和更新 Agent 的权限模式配置
const PermissionModeToolRuntime = ({ context }: { context: PermissionModeToolContext }) => {
  const { launcher, session: _session } = context;

  // info TODO: 通过 useAgent(agentId) 获取 agent 的 permission_mode
  const currentMode = 'default';

  // info TODO: 实现 handleSelectMode，调用 updateAgent 更新 permission_mode
  const handleSelectMode = useCallback(
    (_nextMode: string) => {
      // info TODO: 更新 agent.configuration.permission_mode
    },
    [],
  );

  const permissionModeCards = useMemo(() => getPermissionModeCards(), []);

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
        action: () => handleSelectMode(card.mode),
      })),
    [currentMode, handleSelectMode, permissionModeCards],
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