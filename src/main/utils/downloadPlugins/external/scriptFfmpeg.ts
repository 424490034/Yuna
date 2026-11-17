import type { PluginFfmpegManager } from '../ffmpeg';
import type { PluginFsStorage } from '../fsStorage/fsStorage';
import type {
  DownloadPluginCapabilityName,
  DownloadPluginFfmpegApi,
  DownloadPluginFfmpegScope,
  DownloadPluginHookName,
} from '../types';

/** 脚本上下文记录 */
type ScriptRecord = Record<string, unknown>;

/** 判断普通对象 */
const isRecord = (value: unknown): value is ScriptRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 读取字符串字段
 * @param value 原始值
 * @returns 字符串或空
 */
const readText = (value: unknown): string =>
  typeof value === 'string' && !value.includes('\0') ? value : '';

/**
 * 读取钩子内任务文件
 * @param context 钩子上下文
 * @returns 允许读取的路径
 */
const readContextInputs = (context: unknown): string[] => {
  if (!isRecord(context)) {
    return [];
  }
  const paths = [readText(context.filePath)];
  if (isRecord(context.task)) {
    paths.push(readText(context.task.filePath));
  }
  const available = [...new Set(paths.filter((item) => item.length > 0))];
  if (available.length > 0) {
    return available;
  }
  const dir = isRecord(context.task) ? readText(context.task.dir) : '';
  return dir.length > 0 ? [dir] : [];
};

/**
 * 读取钩子内任务标识
 * @param context 钩子上下文
 * @returns 任务标识
 */
const readContextTaskId = (context: unknown): string | undefined => {
  if (!isRecord(context) || !isRecord(context.task)) {
    return undefined;
  }
  const taskId = readText(context.task.gid);
  return taskId.length > 0 ? taskId : undefined;
};

/**
 * 构造脚本钩子 FFmpeg 范围
 * @param hook 钩子名称
 * @param context 钩子上下文
 * @returns FFmpeg 范围
 */
export const buildScriptHookScope = (
  hook: DownloadPluginHookName,
  context: unknown,
): DownloadPluginFfmpegScope => ({
  mode: 'hook',
  taskId: hook === 'beforeCreate' ? undefined : readContextTaskId(context),
  allowedInputPaths:
    hook === 'beforeCreate' ? [] : readContextInputs(context),
});

/** 创建脚本能力参数 */
export interface ScriptFfmpegOptions {
  /** FFmpeg 管理器 */
  manager: PluginFfmpegManager;
  /** 插件标识 */
  pluginId: string;
  /** 插件文件存储 */
  storage?: PluginFsStorage;
  /** 插件文件存储根目录 */
  storageRoot: string;
  /** 生效权限 */
  permissions: ReadonlySet<DownloadPluginCapabilityName>;
  /** 调用范围 */
  scope: DownloadPluginFfmpegScope;
}

/**
 * 创建脚本插件 FFmpeg 能力
 * @param options 能力参数
 * @returns FFmpeg 能力
 */
export const createScriptFfmpegCapability = (
  options: ScriptFfmpegOptions,
): DownloadPluginFfmpegApi | undefined => {
  if (!options.permissions.has('ffmpeg') || !options.storage) {
    return undefined;
  }
  return options.manager.createSession({
    pluginId: options.pluginId,
    storage: options.storage,
    storageRoot: options.storageRoot,
    scope: options.scope,
  });
};
