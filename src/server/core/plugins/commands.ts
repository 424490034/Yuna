import { PluginError, toPluginError } from './errors';
import { assertPluginJsonSchema } from './schema';
import type {
  HeadlessPluginCommand,
  PluginCommandOptions,
  PluginCommandResult,
  PluginRegistry,
  PluginRuntimeEntry,
} from './types';

/** 创建命令运行时参数 */
export interface CommandRuntimeOptions {
  /** 插件注册表 */
  registry: PluginRegistry;
  /** 执行脚本命令 */
  invokeCommand(
    entry: PluginRuntimeEntry,
    commandId: string,
    payload: unknown,
  ): Promise<unknown>;
  /** 时间源 */
  now: () => number;
  /** 最大调用深度 */
  maxDepth: number;
  /** 限流配置 */
  rateLimit: { maxCalls: number; windowMs: number };
}

/** 命令运行时 */
export interface PluginCommandRuntime {
  /** 执行命令 */
  execute(
    name: string,
    args: unknown,
    options?: PluginCommandOptions,
  ): Promise<PluginCommandResult>;
}

/** 解析限定命令名结果 */
interface ResolvedCommand {
  /** 插件条目 */
  entry: PluginRuntimeEntry;
  /** 命令定义 */
  command: HeadlessPluginCommand;
  /** 限定名 */
  name: string;
}

/**
 * 解析限定命令名
 * @param name 限定命令名
 * @param entries 插件列表
 * @returns 解析结果
 */
const resolveCommandName = (
  name: string,
  entries: PluginRuntimeEntry[],
): ResolvedCommand => {
  const candidates = [...entries].sort(
    (left, right) => right.manifest.id.length - left.manifest.id.length,
  );
  for (const entry of candidates) {
    const prefix = `${entry.manifest.id}.`;
    if (!name.startsWith(prefix)) {
      continue;
    }
    const commandId = name.slice(prefix.length);
    const command = entry.manifest.commands?.find(
      (item) => item.id === commandId,
    );
    if (command) {
      return { entry, command, name };
    }
  }
  throw new PluginError(
    'PLUGIN_COMMAND_NOT_FOUND',
    404,
    `插件命令不存在：${name}`,
  );
};

/**
 * 创建命令运行时
 * @param options 运行时参数
 * @returns 命令运行时
 */
export const createCommandRuntime = ({
  registry,
  invokeCommand,
  now,
  maxDepth,
  rateLimit,
}: CommandRuntimeOptions): PluginCommandRuntime => {
  const calls = new Map<string, number[]>();

  /** 检查并记录限流 */
  const checkRateLimit = (key: string): void => {
    const current = now();
    const windowStart = current - rateLimit.windowMs;
    const history = (calls.get(key) ?? []).filter(
      (time) => time > windowStart,
    );
    if (history.length >= rateLimit.maxCalls) {
      calls.set(key, history);
      throw new PluginError(
        'PLUGIN_COMMAND_RATE_LIMITED',
        429,
        `插件命令调用过于频繁：${key}`,
      );
    }
    history.push(current);
    calls.set(key, history);
  };

  /** 记录审计日志 */
  const audit = (entry: PluginRuntimeEntry, detail: string): void => {
    registry.appendLog(entry.manifest.id, 'info', `[audit] ${detail}`);
  };

  return {
    async execute(
      name: string,
      args: unknown,
      options: PluginCommandOptions = {},
    ): Promise<PluginCommandResult> {
      const caller = options.caller ?? 'internal';
      const depth = options.depth ?? 0;
      const { entry, command } = resolveCommandName(name, registry.list());
      if (!entry.enabled) {
        throw new PluginError(
          'PLUGIN_DISABLED',
          409,
          `插件未启用：${entry.manifest.id}`,
        );
      }
      if (caller === 'route' && !command.public) {
        throw new PluginError(
          'PLUGIN_COMMAND_NOT_PUBLIC',
          403,
          `插件命令未公开：${name}`,
        );
      }
      if (depth > maxDepth) {
        throw new PluginError(
          'PLUGIN_COMMAND_DEPTH_EXCEEDED',
          400,
          `插件命令调用深度超过限制：${depth} > ${maxDepth}`,
        );
      }
      if (!entry.manifest.main) {
        throw new PluginError(
          'PLUGIN_COMMAND_NOT_FOUND',
          404,
          `插件命令未实现：${name}`,
        );
      }
      checkRateLimit(name);
      if (command.params) {
        assertPluginJsonSchema(
          command.params,
          args,
          'PLUGIN_COMMAND_INVALID_ARGUMENTS',
          `命令 ${name} 参数`,
        );
      }
      const startedAt = now();
      try {
        const value = await invokeCommand(entry, command.id, args);
        if (command.result) {
          assertPluginJsonSchema(
            command.result,
            value,
            'PLUGIN_COMMAND_INVALID_RESULT',
            `命令 ${name} 结果`,
          );
        }
        const durationMs = now() - startedAt;
        audit(
          entry,
          `command=${name} caller=${caller} depth=${depth} status=ok duration=${durationMs}ms`,
        );
        return {
          name,
          pluginId: entry.manifest.id,
          commandId: command.id,
          value,
          durationMs,
        };
      } catch (error) {
        const pluginError = toPluginError(
          error,
          'PLUGIN_COMMAND_FAILED',
          500,
        );
        audit(
          entry,
          `command=${name} caller=${caller} depth=${depth} status=error code=${pluginError.code} message=${pluginError.message.slice(0, 200)}`,
        );
        throw pluginError;
      }
    },
  };
};
