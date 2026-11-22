import { t } from '../../../i18n';
import type { MenuProps } from 'antd';
import type {
  DownloadPluginDescriptor,
  DownloadPluginOperation,
  DownloadPluginOperationPayload,
  DownloadPluginTaskSnapshot,
} from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadTaskView } from '../types';

/** 插件操作菜单键前缀 */
export const PLUGIN_OPERATION_KEY_PREFIX = 'plugin-operation:';

/** 插件操作菜单父级键 */
export const PLUGIN_OPERATION_MENU_KEY = 'plugin-actions';

/** 解析后的插件操作菜单键 */
export interface ParsedPluginOperationKey {
  /** 插件标识 */
  pluginId: string;
  /** 操作标识 */
  operationId: string;
}

/**
 * 判断操作是否适用于任务状态
 * @param operation 任务操作
 * @param status 任务状态
 * @returns 是否适用
 */
export const isOperationAvailable = (
  operation: DownloadPluginOperation,
  status: string,
): boolean => {
  const statuses = operation.statuses;
  if (!statuses || statuses.length === 0) {
    return true;
  }
  return (statuses as string[]).includes(status);
};

/**
 * 判断插件操作命令是否已声明
 * @param plugin 插件描述
 * @param operation 任务操作
 * @returns 命令是否存在
 */
export const hasOperationCommand = (
  plugin: DownloadPluginDescriptor,
  operation: DownloadPluginOperation,
): boolean =>
  (plugin.manifest.commands ?? []).some(
    (command) => command.id === operation.command,
  );

/**
 * 构建插件操作菜单项
 * @param task 任务
 * @param plugins 插件列表
 * @returns 菜单项
 */
export const buildPluginOperationMenuItems = (
  task: DownloadTaskView,
  plugins: DownloadPluginDescriptor[],
): MenuProps['items'] => {
  const groups: NonNullable<MenuProps['items']> = [];
  plugins.forEach((plugin) => {
    if (!plugin.enabled) {
      return;
    }
    const operations = (plugin.manifest.operations ?? []).filter(
      (operation) =>
        isOperationAvailable(operation, task.status) &&
        hasOperationCommand(plugin, operation),
    );
    if (operations.length === 0) {
      return;
    }
    groups.push({
      key: `plugin-group:${plugin.manifest.id}`,
      label: plugin.manifest.name,
      children: operations.map((operation) => ({
        key: `${PLUGIN_OPERATION_KEY_PREFIX}${plugin.manifest.id}:${operation.id}`,
        label: operation.title,
      })),
    });
  });
  if (groups.length === 0) {
    return [];
  }
  return [
    { type: 'divider' },
    {
      key: PLUGIN_OPERATION_MENU_KEY,
      label: t("Plugin actions"),
      children: groups,
    },
  ];
};

/**
 * 解析插件操作菜单键
 * @param key 菜单键
 * @returns 插件与操作标识
 */
export const parsePluginOperationKey = (
  key: string,
): ParsedPluginOperationKey | null => {
  if (!key.startsWith(PLUGIN_OPERATION_KEY_PREFIX)) {
    return null;
  }
  const rest = key.slice(PLUGIN_OPERATION_KEY_PREFIX.length);
  const separator = rest.indexOf(':');
  if (separator <= 0 || separator === rest.length - 1) {
    return null;
  }
  return {
    pluginId: rest.slice(0, separator),
    operationId: rest.slice(separator + 1),
  };
};

/**
 * 将任务视图映射为插件任务快照
 * @param task 任务视图
 * @returns 任务快照
 */
export const mapTaskToPluginSnapshot = (
  task: DownloadTaskView,
): DownloadPluginTaskSnapshot => ({
  gid: task.id,
  name: task.name,
  status: task.status,
  dir: task.dir,
  filePath: task.filePath ?? task.dir,
  infoHash: task.infoHash ?? '',
  totalLength: task.totalBytes,
  completedLength: task.completedBytes,
  errorCode: task.errorCode ?? '0',
  errorMessage: task.errorMessage,
  createdAt: task.createdAt,
});

/**
 * 构建插件操作执行载荷
 * @param task 任务视图
 * @param params 操作参数
 * @returns 执行载荷
 */
export const buildOperationPayload = (
  task: DownloadTaskView,
  params: Record<string, string | number | boolean>,
): DownloadPluginOperationPayload => ({
  task: mapTaskToPluginSnapshot(task),
  params,
});
