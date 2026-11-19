import { parseExternalManifest } from '../../../main/utils/downloadPlugins/external/manifestValidator';
import type { DownloadPluginManifest } from '../../../main/utils/downloadPlugins/types';
import { parsePluginJsonSchema } from './schema';
import type {
  HeadlessPluginCommand,
  HeadlessPluginManifest,
} from './types';

/** 命令标识格式 */
const COMMAND_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

/** 最大命令数量 */
const MAX_COMMANDS = 32;

/** 命令允许字段 */
const COMMAND_KEYS: ReadonlySet<string> = new Set([
  'id',
  'title',
  'description',
  'public',
  'params',
  'result',
]);

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 读取非空字符串
 * @param value 原始值
 * @param field 字段名
 * @param maxLength 最大长度
 * @returns 字符串
 */
const readString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`清单字段 ${field} 必须为非空字符串`);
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
 * 解析扩展命令列表
 * @param value 原始命令列表
 * @returns 扩展命令列表
 */
export const parseHeadlessCommands = (
  value: unknown,
): HeadlessPluginCommand[] => {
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
    Object.keys(item).forEach((key) => {
      if (!COMMAND_KEYS.has(key)) {
        throw new Error(`命令包含未知字段：${key}`);
      }
    });
    const id = readString(item.id, 'commands.id', 64);
    if (!COMMAND_ID_PATTERN.test(id)) {
      throw new Error(`命令标识不合法：${id}`);
    }
    if (ids.has(id)) {
      throw new Error(`命令标识重复：${id}`);
    }
    ids.add(id);
    if (item.public !== undefined && typeof item.public !== 'boolean') {
      throw new Error(`命令 ${id} 的 public 必须为布尔值`);
    }
    const command: HeadlessPluginCommand = {
      id,
      title: readString(item.title, 'commands.title', 80),
      public: item.public === true,
    };
    if (item.description !== undefined) {
      command.description = readString(
        item.description,
        'commands.description',
        500,
      );
    }
    if (item.params !== undefined) {
      command.params = parsePluginJsonSchema(
        item.params,
        `commands.${id}.params`,
      );
    }
    if (item.result !== undefined) {
      command.result = parsePluginJsonSchema(
        item.result,
        `commands.${id}.result`,
      );
    }
    return command;
  });
};

/**
 * 解析 Headless 外部插件清单
 * 基础字段复用桌面清单校验，命令字段扩展 public 与参数/结果 schema
 * @param value 原始清单
 * @returns Headless 清单
 */
export const parseHeadlessManifest = (
  value: unknown,
): HeadlessPluginManifest => {
  const base: DownloadPluginManifest = parseExternalManifest(value);
  if (!isRecord(value)) {
    throw new Error('plugin.json 必须为对象');
  }
  const commands = parseHeadlessCommands(value.commands);
  return {
    ...base,
    commands,
  };
};
