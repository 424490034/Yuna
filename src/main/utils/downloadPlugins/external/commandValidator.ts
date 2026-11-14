import type { DownloadPluginCommand } from '../types';

/** 命令标识格式 */
const COMMAND_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

/** 最大命令数量 */
const MAX_COMMANDS = 32;

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取非空字符串 */
const readString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  if (typeof value !== 'string') {
    throw new Error(`清单字段 ${field} 必须为字符串`);
  }
  if (!value.trim()) {
    throw new Error(`清单字段 ${field} 不能为空`);
  }
  if (value.length > maxLength) {
    throw new Error(`清单字段 ${field} 超过长度限制`);
  }
  if (value.includes('\0')) {
    throw new Error(`清单字段 ${field} 包含非法字符`);
  }
  return value;
};

/**
 * 解析插件命令
 * @param value 清单命令字段
 * @returns 命令列表
 */
export const parseCommands = (value: unknown): DownloadPluginCommand[] => {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('清单字段 commands 必须为数组');
  }
  if (value.length > MAX_COMMANDS) {
    throw new Error(`命令数量超过限制：${MAX_COMMANDS}`);
  }
  const ids = new Set<string>();
  return value.map((item) => {
    if (!isRecord(item)) {
      throw new Error('插件命令必须为对象');
    }
    const id = readString(item.id, 'commands.id', 64);
    if (!COMMAND_ID_PATTERN.test(id)) {
      throw new Error(`命令标识不合法：${id}`);
    }
    if (ids.has(id)) {
      throw new Error(`命令标识重复：${id}`);
    }
    ids.add(id);
    const command: DownloadPluginCommand = {
      id,
      title: readString(item.title, 'commands.title', 80),
    };
    if (item.description !== undefined) {
      command.description = readString(
        item.description,
        'commands.description',
        500,
      );
    }
    return command;
  });
};
