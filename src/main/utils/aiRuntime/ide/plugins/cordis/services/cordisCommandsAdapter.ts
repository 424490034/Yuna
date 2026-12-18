/**
 * cordisCommandsAdapter — cordis `ctx.commands` 服务实现（宿主侧）。
 *
 * 职责：
 *   1. 暴露 DSH 兼容命令面：register / list / find / execute
 *   2. 注册时投影进 cordis 贡献注册表（宿主命令三源之一）
 *   3. 命令 handler 由插件提供；prompt 型命令把正文交宿主展开，handler 型直接调用
 *
 * 约束：同一插件内 slash 重复 fail-loud；slash 归一为小写不带前导 /。
 */
import { registerCordisCommand } from '../cordisContributionRegistry';
import { getSharedPluginState } from '../../sharedPluginState';

/** 命令 handler 返回值 */
export interface CordisCommandRunResult {
  /** 结果正文（回填会话） */
  body?: string;
  /** 是否以提示词方式注入而非直接展示 */
  asPrompt?: boolean;
}

/** 命令定义（DSH 风格最小面） */
export interface CordisCommandDefinitionLike {
  /** 命令名（不带 /） */
  name: string;
  /** 展示名 */
  title?: string;
  /** 描述 */
  description?: string;
  /** 命令正文（prompt/template 型） */
  body?: string;
  /** 是否以提示词方式注入 */
  prompt?: boolean;
  /** 执行体（handler 型） */
  execute?: (args: string, ctx: unknown) => Promise<CordisCommandRunResult | void> | CordisCommandRunResult | void;
}

/** 命令注册表项 */
interface CommandRecord {
  /** 定义 */
  definition: CordisCommandDefinitionLike;
  /** 所属插件 */
  pluginId: string;
}

/** 文件回执解析器（官方契约：单槽，跨插件全局共享） */
type FileReceiptResolver = (receipt: string) => unknown;

/** 文件回执解析槽（跨 chunk 共享单例；owner 用于卸载清理） */
const fileReceiptState = getSharedPluginState('cordisCommandsAdapter.fileReceipt', () => ({
  resolver: undefined as FileReceiptResolver | undefined,
  owner: undefined as string | undefined,
}));

/** 全局命令表（slash → 记录；跨 chunk 共享单例） */
const commands: Map<string, CommandRecord> = getSharedPluginState(
  'cordisCommandsAdapter.commands',
  () => new Map<string, CommandRecord>(),
);

/**
 * 归一 slash（去前导 /、trim、小写）
 *
 * @param raw 原始命令名
 * @returns 归一后的 slash
 */
function normalizeSlash(raw: string): string {
  return raw.trim().replace(/^\/+/, '').toLowerCase();
}

/**
 * 查找命令定义
 *
 * @param slash 命令标识
 * @returns 命令定义；未注册返回 undefined
 */
export function findCordisCommand(slash: string): CordisCommandDefinitionLike | undefined {
  return commands.get(normalizeSlash(slash))?.definition;
}

/**
 * 执行命令（handler 型直接调用；prompt 型返回正文交宿主展开）
 *
 * @param params slash、参数字符串
 * @returns 执行结果
 */
export async function executeCordisCommand(params: {
  slash: string;
  args: string;
}): Promise<CordisCommandRunResult> {
  const definition = findCordisCommand(params.slash);
  if (!definition) {
    throw new Error(`cordis command "/${normalizeSlash(params.slash)}" not found`);
  }
  if (definition.execute) {
    const result = await definition.execute(params.args, undefined);
    if (result && typeof result === 'object') {
      return result;
    }
    return { body: typeof result === 'string' ? result : undefined };
  }
  return {
    body: (definition.body ?? '').replace(/\{\{\s*args\s*\}\}/g, params.args),
    asPrompt: definition.prompt === true,
  };
}

/**
 * 创建某插件的 commands 服务实例
 *
 * @param pluginId 插件 id
 * @returns DSH 兼容 commands 服务对象
 */
export function createCordisCommandsService(pluginId: string): Record<string, unknown> {
  /** 本插件已注册命令 */
  const local = new Map<string, CordisCommandDefinitionLike>();

  /**
   * 注册命令
   *
   * @param definition 命令定义
   * @returns 取消注册函数
   */
  const register = (definition: CordisCommandDefinitionLike): (() => void) => {
    const slash = normalizeSlash(typeof definition?.name === 'string' ? definition.name : '');
    if (!slash) {
      throw new Error(`invalid cordis command name "${definition?.name ?? ''}"`);
    }
    if (commands.has(slash)) {
      throw new Error(
        `cordis command "/${slash}" already registered by plugin "${commands.get(slash)?.pluginId ?? 'unknown'}"`,
      );
    }
    local.set(slash, definition);
    commands.set(slash, { definition, pluginId });
    const offContribution = registerCordisCommand({
      pluginId,
      slash,
      name: definition.title ?? slash,
      description: definition.description ?? '',
      body: definition.body ?? '',
      invocation: definition.prompt === true ? 'prompt' : 'template',
    });

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      local.delete(slash);
      const current = commands.get(slash);
      if (current?.definition === definition) {
        commands.delete(slash);
      }
      offContribution();
    };
  };

  /**
   * 列出本插件命令
   *
   * @returns 定义数组
   */
  const list = (): CordisCommandDefinitionLike[] => [...local.values()];

  /**
   * 按 slash 查找（仅本插件范围）
   *
   * @param slash 命令标识
   * @returns 定义或 undefined
   */
  const find = (slash: string): CordisCommandDefinitionLike | undefined =>
    local.get(normalizeSlash(slash));

  /**
   * 执行本插件命令
   *
   * @param slash 命令标识
   * @param args 参数串
   * @returns 执行结果
   */
  const execute = async (slash: string, args = ''): Promise<CordisCommandRunResult> => {
    if (!local.has(normalizeSlash(slash))) {
      throw new Error(`cordis command "/${normalizeSlash(slash)}" not owned by plugin "${pluginId}"`);
    }
    return executeCordisCommand({ slash, args });
  };

  /**
   * 注册文件回执解析器（官方契约：全局单槽，重复注册抛错）
   *
   * @param resolver 回执解析器
   * @returns 幂等 disposer（仅清理本插件注册的槽位）
   */
  const registerFileReceiptResolver = (resolver: FileReceiptResolver): (() => void) => {
    if (typeof resolver !== 'function') {
      throw new TypeError('commands.registerFileReceiptResolver requires a resolver function');
    }
    if (fileReceiptState.resolver !== undefined) {
      throw new Error('commands: a file receipt resolver is already registered');
    }
    fileReceiptState.resolver = resolver;
    fileReceiptState.owner = pluginId;
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      if (fileReceiptState.resolver === resolver) {
        fileReceiptState.resolver = undefined;
        fileReceiptState.owner = undefined;
      }
    };
  };

  return { register, list, find, execute, registerFileReceiptResolver };
}

/**
 * 回收某插件的全部命令（运行时卸载时调用）
 *
 * @param pluginId 插件 id
 */
export function disposeCordisCommands(pluginId: string): void {
  for (const [slash, record] of [...commands.entries()]) {
    if (record.pluginId === pluginId) {
      commands.delete(slash);
    }
  }
  // info 同步回收本插件注册的文件回执解析器槽位
  if (fileReceiptState.owner === pluginId) {
    fileReceiptState.resolver = undefined;
    fileReceiptState.owner = undefined;
  }
}

/**
 * 清空全部命令表（运行时整体关闭时调用，避免重启后同名注册冲突）
 */
export function resetCordisCommands(): void {
  commands.clear();
  fileReceiptState.resolver = undefined;
  fileReceiptState.owner = undefined;
}
