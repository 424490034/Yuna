import { app, type MenuItemConstructorOptions } from 'electron';
import {
  buildEditMenu,
  buildHelpMenu,
  buildWindowMenu,
} from './staticApplicationMenu';
import {
  getCommandsByGroup,
  getDownloadCommand,
  isDownloadCommandEnabled,
  type DownloadCommandContext,
} from '../shared/download/commands';
import {
  normalizeAccelerator,
  parseAccelerator,
} from '../shared/download/accelerators';

/** 下载中心菜单入口载荷 */
export type DownloadMenuIngress =
  | { kind: 'navigate'; navKey: 'downloads' | 'settings' }
  | { kind: 'add'; mode: 'links' | 'torrent' }
  | { kind: 'command'; commandId: string };

/** 允许注册到原生菜单的命令，避免与渲染层快捷键重复触发 */
const NATIVE_ACCELERATOR_COMMANDS = new Set([
  'app.new-task',
  'app.open-torrent',
  'app.downloads',
  'app.settings',
  'app.command-palette',
  'app.keyboard-shortcuts',
]);

/**
 * 判断是否会与文本编辑冲突
 * @param accelerator 快捷键
 * @returns 是否文本编辑快捷键
 */
const isTextEditingAccelerator = (accelerator: string): boolean => {
  const parsed = parseAccelerator(accelerator);
  if (!parsed) {
    return false;
  }
  if (parsed.key === 'Delete' && !parsed.alt) {
    return true;
  }
  return (
    parsed.commandOrControl &&
    ['A', 'C', 'V', 'X', 'Y', 'Z'].includes(parsed.key)
  );
};

/** 菜单构建参数 */
export interface DownloadApplicationMenuOptions {
  /** 生效快捷键 */
  bindings: Record<string, string | null>;
  /** 启用上下文 */
  context: DownloadCommandContext;
  /** 发送菜单入口 */
  sendIngress: (payload: DownloadMenuIngress) => void;
}

/**
 * 解析命令菜单快捷键
 * @param commandId 命令标识
 * @param bindings 生效快捷键
 * @returns 快捷键
 */
const resolveAccelerator = (
  commandId: string,
  bindings: Record<string, string | null>,
): string | undefined => {
  const command = getDownloadCommand(commandId);
  const hasOverride = Object.prototype.hasOwnProperty.call(bindings, commandId);
  const raw = hasOverride
    ? bindings[commandId]
    : command?.defaultAccelerator ?? null;
  return normalizeAccelerator(raw) ?? undefined;
};

/**
 * 构建命令菜单项
 * @param commandId 命令标识
 * @param options 菜单参数
 * @returns 菜单项
 */
const buildCommandItem = (
  commandId: string,
  options: DownloadApplicationMenuOptions,
): MenuItemConstructorOptions | null => {
  const command = getDownloadCommand(commandId);
  if (!command) {
    return null;
  }
  const accelerator = NATIVE_ACCELERATOR_COMMANDS.has(commandId)
    ? resolveAccelerator(commandId, options.bindings)
    : undefined;
  return {
    label: command.menuLabel,
    accelerator:
      accelerator && !isTextEditingAccelerator(accelerator)
        ? accelerator
        : undefined,
    enabled: isDownloadCommandEnabled(command, options.context),
    click: () => options.sendIngress({ kind: 'command', commandId }),
  };
};

/**
 * 按分组构建命令菜单项
 * @param group 分组
 * @param options 菜单参数
 * @returns 菜单项列表
 */
const buildCommandItems = (
  group: 'file' | 'task' | 'view',
  options: DownloadApplicationMenuOptions,
): MenuItemConstructorOptions[] => {
  const items: MenuItemConstructorOptions[] = [];
  getCommandsByGroup(group).forEach((command) => {
    const item = buildCommandItem(command.id, options);
    if (item) {
      items.push(item);
    }
  });
  return items;
};

/**
 * 构建文件菜单
 * @param options 菜单参数
 * @returns 菜单项
 */
const buildFileMenu = (
  options: DownloadApplicationMenuOptions,
): MenuItemConstructorOptions => {
  const commands = getCommandsByGroup('file');
  const items: MenuItemConstructorOptions[] = [];
  commands.forEach((command, index) => {
    if (index === 2) {
      items.push({ type: 'separator' });
    }
    const item = buildCommandItem(command.id, options);
    if (item) {
      items.push(item);
    }
  });
  items.push(
    { type: 'separator' },
    { role: 'close', label: '关闭窗口' },
    { role: 'quit', label: '退出' },
  );
  return { label: '文件', submenu: items };
};

/**
 * 构建任务菜单
 * @param options 菜单参数
 * @returns 菜单项
 */
const buildTaskMenu = (
  options: DownloadApplicationMenuOptions,
): MenuItemConstructorOptions => {
  const items: MenuItemConstructorOptions[] = [];
  getCommandsByGroup('task').forEach((command) => {
    if (command.id === 'task.remove') {
      items.push({ type: 'separator' });
    }
    const item = buildCommandItem(command.id, options);
    if (item) {
      items.push(item);
    }
  });
  return { label: '任务', submenu: items };
};
/**
 * 构建视图菜单
 * @param options 菜单参数
 * @returns 菜单项
 */
const buildViewMenu = (
  options: DownloadApplicationMenuOptions,
): MenuItemConstructorOptions => ({
  label: '视图',
  submenu: [
    ...buildCommandItems('view', options),
    { type: 'separator' },
    { role: 'reload', label: '重新加载' },
    { role: 'forceReload', label: '强制重新加载' },
    { role: 'toggleDevTools', label: '开发者工具' },
    { type: 'separator' },
    { role: 'resetZoom', label: '实际大小' },
    { role: 'zoomIn', label: '放大' },
    { role: 'zoomOut', label: '缩小' },
    { type: 'separator' },
    { role: 'togglefullscreen', label: '切换全屏' },
  ],
});

/**
 * 构建 Darwin 菜单模板
 * @param options 菜单参数
 * @returns 菜单模板
 */
export const buildDarwinTemplate = (
  options: DownloadApplicationMenuOptions,
): MenuItemConstructorOptions[] => [
  {
    label: app.name,
    submenu: [
      { role: 'about', label: `关于 ${app.name}` },
      { type: 'separator' },
      { role: 'services', label: '服务' },
      { type: 'separator' },
      { role: 'hide', label: '隐藏' },
      { role: 'hideOthers', label: '隐藏其他' },
      { role: 'unhide', label: '全部显示' },
      { type: 'separator' },
      { role: 'quit', label: '退出' },
    ],
  },
  buildFileMenu(options),
  buildEditMenu(),
  buildTaskMenu(options),
  buildViewMenu(options),
  buildWindowMenu(),
  buildHelpMenu(),
];

/**
 * 构建默认菜单模板
 * @param options 菜单参数
 * @returns 菜单模板
 */
export const buildDefaultTemplate = (
  options: DownloadApplicationMenuOptions,
): MenuItemConstructorOptions[] => [
  buildFileMenu(options),
  buildEditMenu(),
  buildTaskMenu(options),
  buildViewMenu(options),
  buildWindowMenu(),
  buildHelpMenu(),
];
