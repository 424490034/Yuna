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
  titleKey: string;
  titleFallback: string;
  descriptionKey: string;
  descriptionFallback: string;
  warningKey?: string;
  warningFallback?: string;
  dangerous?: boolean;
}

const getPermissionModeCards = (): PermissionModeCard[] => {
  // info TODO: 接入真实的权限模式卡片列表
  return [
    {
      mode: 'default',
      titleKey: 'agent.settings.permissionMode.default.title',
      titleFallback: 'Default',
      descriptionKey: 'agent.settings.permissionMode.default.description',
      descriptionFallback: 'Ask for permission for each action',
    },
    {
      mode: 'acceptEdits',
      titleKey: 'agent.settings.permissionMode.acceptEdits.title',
      titleFallback: 'Accept Edits',
      descriptionKey: 'agent.settings.permissionMode.acceptEdits.description',
      descriptionFallback: 'Auto-accept file edits',
    },
    {
      mode: 'plan',
      titleKey: 'agent.settings.permissionMode.plan.title',
      titleFallback: 'Plan Mode',
      descriptionKey: 'agent.settings.permissionMode.plan.description',
      descriptionFallback: 'Plan first, then execute',
    },
    {
      mode: 'bypassPermissions',
      titleKey: 'agent.settings.permissionMode.bypassPermissions.title',
      titleFallback: 'Bypass Permissions',
      descriptionKey: 'agent.settings.permissionMode.bypassPermissions.description',
      descriptionFallback: 'Allow all actions without asking',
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
  const { t, launcher, session: _session } = context;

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
  const tooltipTitle = modeCard ? t(modeCard.titleKey, modeCard.titleFallback) : '';

  // info 构建子菜单：每个权限模式卡片一个条目
  const modeSubmenu = useMemo(
    () =>
      permissionModeCards.map((card, index) => ({
        id: `permission-mode-${card.mode}`,
        kind: 'command' as const,
        sources: ['popover'] as const,
        order: 80 + index / 100,
        label: t(card.titleKey, card.titleFallback),
        description: t(card.descriptionKey, card.descriptionFallback),
        searchAliases: getQuickPanelSearchAliases(card.titleKey, [
          t(card.titleKey, card.titleFallback),
          t(card.descriptionKey, card.descriptionFallback),
        ]),
        icon: null,
        active: card.mode === currentMode,
        action: () => handleSelectMode(card.mode),
      })),
    [currentMode, handleSelectMode, permissionModeCards, t],
  );

  // info 注册 launcher
  useEffect(() => {
    return launcher.registerLaunchers([
      {
        ...PERMISSION_MODE_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'],
        label: t('agent.settings.permissionMode.title', 'Permission Mode'),
        description: '',
        searchAliases: getQuickPanelSearchAliases('agent.settings.permissionMode.title'),
        suffix: tooltipTitle,
        submenu: modeSubmenu,
      },
    ]);
  }, [currentMode, launcher, modeSubmenu, t, tooltipTitle]);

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