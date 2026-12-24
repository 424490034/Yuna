/** DSH 插件上下文菜单的 IDE 共享弹层出口。 */
import { Fragment, useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSyncExternalStore } from 'react';

import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { getDshShortcutsService } from '../../extensions/dshRuntime/dshShortcutsService';
import type { DshShortcutCatalogEntry } from '../../extensions/dshRuntime/dshShortcutContracts';
import { PluginSlotOutlet } from '../../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import type { PluginSlotContext } from '../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { DshContextMenuSurface, toDshContextMenuItems, type DshContextMenuItem } from './DshContextMenuSurface';
import {
  getDshContextMenuService,
  type DshContextMenuIcon,
  type DshContextMenuTarget,
  type DshMenuActionView,
} from '../../extensions/dshRuntime/dshContextMenuService';

/** 从目标值中提取会话键；未知扩展目标没有会话归属时保持 root 语义。 */
function targetThreadId(target: DshContextMenuTarget): string | null {
  const value = target.value.sessionId;
  return typeof value === 'string' && value ? value : null;
}

/** 渲染一个插件动作图标贡献。 */
function ContextMenuIconView({
  icon,
  context,
}: {
  icon: DshContextMenuIcon;
  context: PluginSlotContext;
}): ReactNode {
  return (
    <PluginSlotOutlet
      slotId="contextMenu.icon"
      context={context}
      entryKey={icon.key}
      ownerProps={{ icon }}
    />
  );
}

/** 把带执行能力的动作树投影为宿主菜单项树。 */
/** 用当前快捷键目录投影纯展示键帽；执行仍只调用动作自己的 run 回调。 */
function shortcutOf(
  commandId: string | undefined,
  catalog: readonly DshShortcutCatalogEntry[],
): Pick<DshContextMenuItem, 'shortcut' | 'shortcutAria'> {
  if (commandId === undefined) return {};
  const entry = catalog.find((candidate) => candidate.id === commandId);
  if (entry === undefined || entry.keys.length === 0) return {};
  return {
    shortcut: <span aria-hidden="true">
      {entry.keys.map((key, index) => <kbd key={`${key}:${index}`}>{key}</kbd>) }
    </span>,
    shortcutAria: entry.aria,
  };
}

/** 把动作装饰为宿主菜单项；插件内容槽仍由共享工厂渲染。 */
function toMenuItems(
  actions: readonly DshMenuActionView[],
  context: PluginSlotContext,
  select: (id: string) => void,
  catalog: readonly DshShortcutCatalogEntry[],
): DshContextMenuItem[] {
  return toDshContextMenuItems(actions, (action) => ({
    ...shortcutOf(action.commandId, catalog),
    ...(action.icon === undefined ? {} : { customIcon: <ContextMenuIconView icon={action.icon} context={context} /> }),
  }), select);
}

/** 渲染菜单内插件内容槽；动作区继续由 IDE 已有菜单样式承载。 */
function ContextMenuContent({
  context,
  target,
  dismiss,
}: {
  context: PluginSlotContext;
  target: DshContextMenuTarget;
  dismiss: () => void;
}): ReactNode {
  return (
    <PluginSlotOutlet
      slotId="contextMenu.content"
      context={context}
      entryKey={target.kind}
      ownerProps={{ target, dismiss }}
    />
  );
}

/** 全局上下文菜单出口；由应用壳挂载一次。 */
export function DshContextMenuOverlay(): ReactNode {
  const service = getDshContextMenuService();
  const presentation = useSyncExternalStore(
    service.presentation.subscribe,
    service.presentation.getSnapshot,
    service.presentation.getSnapshot,
  );
  const shortcutCatalog = getDshShortcutsService().catalog;
  const catalog = useSyncExternalStore(
    shortcutCatalog.subscribe,
    shortcutCatalog.getSnapshot,
    shortcutCatalog.getSnapshot,
  );
  const { t } = useI18n();
  const target = presentation.target;
  const context: PluginSlotContext = {
    threadId: target ? targetThreadId(target) : null,
    workspaceRoot: null,
    activeWorkflowId: null,
    t: t as (key: string, params?: Record<string, string | number>) => string,
  };
  const items = toMenuItems(
    presentation.items.filter((item) => item.afterContent !== true),
    context,
    service.select,
    catalog,
  );
  const afterItems = toMenuItems(
    presentation.items.filter((item) => item.afterContent === true),
    context,
    service.select,
    catalog,
  );
  const content = target ? (
    <ContextMenuContent context={context} target={target} dismiss={service.close} />
  ) : null;
  const notice = presentation.notice;
  const noticeId = notice?.id;
  useEffect(() => {
    if (noticeId === undefined) return;
    // 与官方 Toast 的 3 秒停留和 1 秒淡出完成时点一致，避免反馈永久遗留。
    const timer = setTimeout(() => service.dismissNotice(noticeId), 4000);
    return () => clearTimeout(timer);
  }, [noticeId, service]);
  useEffect(() => {
    const pointerDown = (event: PointerEvent): void => {
      const targetNode = event.target as Node;
      if (event.button === 2 || (targetNode as Partial<Element>).closest?.('[data-context-menu-trigger], [role="menu"]')) return;
      service.close();
    };
    const contextMenu = (event: MouseEvent): void => {
      if (!event.defaultPrevented) service.close();
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !service.isPreparing()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      service.close();
    };
    document.addEventListener('pointerdown', pointerDown);
    document.addEventListener('contextmenu', contextMenu);
    window.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', pointerDown);
      document.removeEventListener('contextmenu', contextMenu);
      window.removeEventListener('keydown', escape, true);
    };
  }, [service]);
  return (
    <Fragment>
      {target ? (
        <DshContextMenuSurface
          x={presentation.point.x}
          y={presentation.point.y}
          items={items}
          content={content}
          footerItems={afterItems}
          exiting={presentation.exiting}
          menuId={`dsh-context-menu-${presentation.occurrence}`}
          onClose={service.close}
          zIndex={14000}
        />
      ) : null}
      {notice ? createPortal(
        <div
          className={`ref-sub-agent-bg-toast ${notice.success ? 'is-ok' : 'is-err'}`}
          role="status"
          data-dsh-context-menu-notice
        >
          <span>{notice.text}</span>
          {notice.action ? (
            <button type="button" onClick={notice.action.onClick}>{notice.action.label}</button>
          ) : null}
          <button type="button" aria-label={t('common.close')} onClick={() => { if (noticeId !== undefined) service.dismissNotice(noticeId); }}>×</button>
        </div>,
        document.body,
      ) : null}
    </Fragment>
  );
}
