/**
 * AppOverlayOutlet — 全屏浮层槽位出口（shell.overlay，渲染层）。
 *
 * 收编 dsh 生态的窗口根浮层（如 dsh-pet 桌宠 overlay）：固定定位覆盖整个窗口，
 * 容器自身不拦截鼠标（pointer-events none），插件子元素自开命中区。
 * 挂在 YunaWorkspace 根，随明暗主题自动适配（dsw 令牌别名在 .yuna-scope 作用域生效）。
 */
import { useMemo, type ReactElement } from 'react';

import { useI18n } from '../../../../../agent-chat/src/i18n/I18nContext';
import { PluginSlotOutlet } from '../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import type { PluginSlotContext } from '../../../../../agent-chat/src/extensions/pluginSlotsCore';

/** 全屏浮层槽位出口（窗口根层挂载） */
export const AppOverlayOutlet = (): ReactElement => {
  const { t } = useI18n();
  // info 浮层无会话/工作区上下文：全 null，仅透传文案函数
  const context = useMemo<PluginSlotContext>(
    () => ({ threadId: null, workspaceRoot: null, activeWorkflowId: null, t }),
    [t],
  );
  return (
    // info 固定定位容器：不产生布局占位；无贡献时 Outlet 返回 null，不渲染该容器
    <div className="ref-app-overlay-root">
      <PluginSlotOutlet slotId="shell.overlay" context={context} />
    </div>
  );
};
