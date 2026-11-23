import { DOWNLOAD_COMMANDS } from './commandCatalog';

export { DOWNLOAD_COMMANDS } from './commandCatalog';

/** 命令作用域 */
export type DownloadCommandScope = 'application' | 'downloads' | 'task';

/** 命令菜单分组 */
export type DownloadCommandMenuGroup = 'file' | 'task' | 'view';

/** 命令启用上下文 */
export interface DownloadCommandContext {
  /** 当前页面 */
  navKey: string;
  /** 是否聚焦任务 */
  hasTask: boolean;
  /** 选中任务数 */
  selectedCount: number;
  /** 可见任务数 */
  visibleCount: number;
  /** 可暂停 */
  canPause: boolean;
  /** 可恢复 */
  canResume: boolean;
  /** 可重试 */
  canRetry: boolean;
  /** 可重新做种 */
  canReseed: boolean;
  /** 正在做种 */
  canStopSeeding: boolean;
}

/** 命令定义 */
export interface DownloadCommandDefinition {
  /** 命令标识 */
  id: string;
  /** 名称文案键 */
  title: string;
  /** 说明文案键 */
  description: string;
  /** 作用域 */
  scope: DownloadCommandScope;
  /** 菜单分组 */
  menuGroup: DownloadCommandMenuGroup;
  /** 菜单顺序 */
  menuOrder: number;
  /** 中文菜单文案 */
  menuLabel: string;
  /** 默认快捷键 */
  defaultAccelerator: string | null;
}

/** 命令启用上下文默认值 */
export const EMPTY_DOWNLOAD_COMMAND_CONTEXT: DownloadCommandContext = {
  navKey: 'downloads',
  hasTask: false,
  selectedCount: 0,
  visibleCount: 0,
  canPause: false,
  canResume: false,
  canRetry: false,
  canReseed: false,
  canStopSeeding: false,
};

/** 命令索引 */
export const DOWNLOAD_COMMAND_MAP: Record<string, DownloadCommandDefinition> =
  Object.fromEntries(DOWNLOAD_COMMANDS.map((command) => [command.id, command]));

/**
 * 获取命令定义
 * @param commandId 命令标识
 * @returns 命令定义
 */
export const getDownloadCommand = (
  commandId: string,
): DownloadCommandDefinition | undefined => DOWNLOAD_COMMAND_MAP[commandId];

/**
 * 判断命令是否启用
 * @param command 命令定义
 * @param context 启用上下文
 * @returns 是否启用
 */
export const isDownloadCommandEnabled = (
  command: DownloadCommandDefinition,
  context: DownloadCommandContext,
): boolean => {
  const inDownloads = context.navKey === 'downloads';
  switch (command.id) {
    case 'app.toggle-inspector':
      return inDownloads;
    case 'app.select-all':
      return inDownloads && context.visibleCount > 0;
    case 'task.pause':
      return inDownloads && context.hasTask && context.canPause;
    case 'task.resume':
      return inDownloads && context.hasTask && context.canResume;
    case 'task.retry':
      return inDownloads && context.hasTask && context.canRetry;
    case 'task.reseed':
      return inDownloads && context.hasTask && context.canReseed;
    case 'task.stop-seeding':
      return inDownloads && context.hasTask && context.canStopSeeding;
    case 'task.copy-link':
    case 'task.open-folder':
    case 'task.remove':
    case 'task.remove-files':
      return inDownloads && context.hasTask;
    default:
      return true;
  }
};

/**
 * 按分组获取命令
 * @param group 菜单分组
 * @returns 命令列表
 */
export const getCommandsByGroup = (
  group: DownloadCommandMenuGroup,
): DownloadCommandDefinition[] =>
  DOWNLOAD_COMMANDS.filter((command) => command.menuGroup === group).sort(
    (left, right) => left.menuOrder - right.menuOrder,
  );

/** 命令状态同步载荷 */
export interface DownloadCommandStatePayload {
  /** 生效快捷键 */
  bindings: Record<string, string | null>;
  /** 启用上下文 */
  context: DownloadCommandContext;
}
