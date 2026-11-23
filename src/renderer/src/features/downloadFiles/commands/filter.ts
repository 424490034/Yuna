import {
  DOWNLOAD_COMMANDS,
  isDownloadCommandEnabled,
  type DownloadCommandContext,
  type DownloadCommandDefinition,
} from '../../../../../shared/download/commands';

/** 过滤后的命令 */
export interface FilteredDownloadCommand {
  /** 命令定义 */
  command: DownloadCommandDefinition;
  /** 是否启用 */
  enabled: boolean;
}

/**
 * 过滤命令目录
 * @param query 搜索词
 * @param context 启用上下文
 * @returns 过滤结果
 */
export const filterDownloadCommands = (
  query: string,
  context: DownloadCommandContext,
): FilteredDownloadCommand[] => {
  const keyword = query.trim().toLowerCase();
  return DOWNLOAD_COMMANDS.filter((command) => {
    if (!keyword) {
      return true;
    }
    return [command.title, command.description, command.id, command.menuLabel]
      .join(' ')
      .toLowerCase()
      .includes(keyword);
  }).map((command) => ({
    command,
    enabled: isDownloadCommandEnabled(command, context),
  }));
};

/**
 * 获取作用域展示键
 * @param scope 作用域
 * @returns 展示键
 */
export const getCommandScopeLabel = (
  scope: DownloadCommandDefinition['scope'],
): string => {
  if (scope === 'task') {
    return 'Task';
  }
  if (scope === 'downloads') {
    return 'Downloads';
  }
  return 'Application';
};
