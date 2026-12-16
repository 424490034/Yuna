/**
 * cordisToolsAdapter — cordis `ctx.tools` 服务实现（宿主侧）。
 *
 * 职责：
 *   1. 对外暴露 DSH 兼容的 tools 服务面：register / get / executable / definitions /
 *      schemas / restrict / resolve / guard / checkGuards / setExecutor / execute
 *   2. 注册时把工具声明投影进 cordis 贡献注册表（宿主聚合口可见）
 *   3. 执行时调用插件提供的 execute(args, exec)，并把结果归一为宿主可回填的形状
 *
 * 约束：
 *   - 保留名 run_code 禁止注册（与 PTC 传输名冲突）
 *   - 同一工具名重复注册 fail-loud（插件缺陷）
 *   - 本模块不引入 cordis 内部类型，仅用结构兼容的最小契约
 */
import { registerCordisTool } from '../cordisContributionRegistry';
import { createDshToolRunContext } from './dshSessionCompat';
import { emitCordisToolsChange } from '../cordisEventBus';
import { getSharedPluginState } from '../../sharedPluginState';

/** 工具执行上下文（插件可见的最小面） */
export interface CordisToolRunContext {
  /** 调用方取消信号（插件应转发给自身异步工作） */
  signal?: AbortSignal;
  /** 追加本轮到模型上下文的额外消息 */
  deferContext?: (message: unknown) => void;
  /** 标记本轮在该工具成功后结束 */
  concludeTurn?: () => void;
}

/** 插件工具定义（DSH 风格最小面） */
export interface CordisToolDefinitionLike {
  /** 工具名（模型可见，唯一） */
  name: string;
  /** 工具描述 */
  description?: string;
  /** JSON Schema（object 根） */
  parameters?: Record<string, unknown>;
  /** 执行体：入参为模型参数，返回规范化结果 */
  execute: (args: unknown, exec: CordisToolRunContext) => Promise<unknown>;
  /** 协作式超时预算（毫秒，仅宿主使用） */
  timeoutMs?: number;
}

/** 工具注册选项（按条件激活） */
export interface CordisToolRegistrationOptions {
  /** 步骤级激活条件（false 表示本步不可见） */
  when?: (context: unknown) => boolean | Promise<boolean>;
}

/** 已注册工具（定义 + 步骤条件） */
interface ToolRegistrationRecord {
  /** 工具定义 */
  definition: CordisToolDefinitionLike;
  /** 步骤级激活条件 */
  when?: (context: unknown) => boolean | Promise<boolean>;
}

/** 工具面板条目（schemas() 投影结果） */
export interface CordisToolSchemaItem {
  /** 工具名 */
  name: string;
  /** 描述 */
  description: string;
  /** 参数 JSON Schema */
  parameters: Record<string, unknown>;
}

/** 工具拒绝原因（guard 返回） */
export type CordisToolGuard = (exec: unknown) => string | { reason: string } | undefined;

/** 保留名（PTC 传输占位，禁止插件占用） */
const RESERVED_TOOL_NAME = 'run_code';

/** 工具名合法字符（与宿主插件工具口径一致） */
const TOOL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** 工具注册表（跨 chunk 共享单例） */
const toolsRegistry = getSharedPluginState('cordisToolsAdapter.state', () => ({
  /** 全局执行表（工具名 → 定义；宿主执行入口按插件 id + 名定位） */
  executableTools: new Map<string, { pluginId: string; definition: CordisToolDefinitionLike }>(),
  /** 按插件 id 分组的工具名集合（整插件卸载用） */
  toolNamesByPlugin: new Map<string, Set<string>>(),
}));
const executableTools = toolsRegistry.executableTools;
const toolNamesByPlugin = toolsRegistry.toolNamesByPlugin;

/** 键构造（插件隔离） */
function toolKey(pluginId: string, name: string): string {
  return `${pluginId}::${name}`;
}

/**
 * 查找可执行工具定义
 *
 * @param params 插件 id 与工具名
 * @returns 工具定义；未注册返回 undefined
 */
export function findCordisTool(params: {
  pluginId: string;
  name: string;
}): CordisToolDefinitionLike | undefined {
  return executableTools.get(toolKey(params.pluginId, params.name))?.definition;
}

/**
 * 执行插件工具（宿主工具调用通道使用）
 *
 * @param params 插件 id、工具名、模型参数、可选取消信号
 * @returns 插件 execute 的返回值
 */
export async function executeCordisTool(params: {
  pluginId: string;
  name: string;
  args: Record<string, unknown>;
  signal?: AbortSignal;
  /** 会话线程 id（exec.agent 会话身份） */
  threadId?: string | null;
  /** 会话工作区根 */
  cwd?: string | null;
  /** 工具调用 id */
  callId?: string;
  /** 会话代理门面（与官方 agents 注册表同一实例） */
  agent?: unknown;
}): Promise<unknown> {
  const definition = findCordisTool({ pluginId: params.pluginId, name: params.name });
  if (!definition) {
    throw new Error(`cordis tool "${params.name}" not found for plugin "${params.pluginId}"`);
  }
  if (params.signal?.aborted) {
    throw new Error(`cordis tool "${params.name}" aborted before dispatch`);
  }
  const timeoutMs =
    typeof definition.timeoutMs === 'number' && definition.timeoutMs > 0 ? definition.timeoutMs : 0;
  // info 补齐 DSH exec 兼容面（agent.session 映射到宿主附加上下文管道）
  const execContext = createDshToolRunContext({
    ...(params.signal ? { signal: params.signal } : {}),
    ...(params.threadId !== undefined ? { threadId: params.threadId } : {}),
    ...(params.cwd !== undefined ? { cwd: params.cwd } : {}),
    name: params.name,
    ...(params.callId ? { callId: params.callId } : {}),
    arguments: params.args,
    ...(params.agent !== undefined ? { agent: params.agent } : {}),
  });
  const execution = Promise.resolve().then(() =>
    definition.execute(params.args, execContext as CordisToolRunContext),
  );
  if (timeoutMs === 0) {
    return execution;
  }
  // info 超时兜底：插件未自行响应 signal 时也必须让宿主工具调用返回，避免整轮挂死
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`cordis tool "${params.name}" timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([execution, timeout]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
    // info 超时获胜后 execution 仍在后台运行：挂 no-op catch 消费插件后续 rejection，
    // info 否则 unhandled rejection 会直接崩溃主进程（与崩溃隔离目标 RD4 相悖）
    execution.catch(() => undefined);
  }
}

/**
 * 把工具注册投影进宿主贡献表与执行表（返回幂等撤销函数）
 *
 * @param params 工具投影参数（归属插件、声明与可执行定义）
 * @returns 撤销投影函数（幂等，撤销后通知工具集变更）
 */
export function projectCordisTool(params: {
  pluginId: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  definition: CordisToolDefinitionLike;
}): () => void {
  const { pluginId, name, description, inputSchema, definition } = params;
  const key = toolKey(pluginId, name);
  // info 宿主聚合口按工具名全局唯一：跨插件冲突由注册表 fail-loud（先注册贡献，失败不留执行表残留）
  const offContribution = registerCordisTool({
    pluginId,
    name,
    description,
    inputSchema,
  });
  executableTools.set(key, { pluginId, definition });
  const names = toolNamesByPlugin.get(pluginId) ?? new Set<string>();
  names.add(name);
  toolNamesByPlugin.set(pluginId, names);
  // info 工具集变化通知：插件/宿主可据 tools/change 刷新可见工具面板
  emitCordisToolsChange();
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    executableTools.delete(key);
    const currentNames = toolNamesByPlugin.get(pluginId);
    if (currentNames) {
      currentNames.delete(name);
      if (currentNames.size === 0) {
        toolNamesByPlugin.delete(pluginId);
      }
    }
    offContribution();
    emitCordisToolsChange();
  };
}

/**
 * 创建某插件的 tools 服务实例
 *
 * @param pluginId 插件 id（贡献归属与隔离键）
 * @returns DSH 兼容 tools 服务对象
 */
export function createCordisToolsService(pluginId: string): Record<string, unknown> {
  /** 本插件已注册工具（工具名 → 记录） */
  const local = new Map<string, ToolRegistrationRecord>();
  /** 本插件注册的步骤级 guard */
  const guards = new Set<CordisToolGuard>();
  /** 当前执行器（宿主注入；缺省视为不可用） */
  let executor: unknown;

  /**
   * 注册工具并投影进贡献注册表
   *
   * @param definition 工具定义
   * @param options 注册选项
   * @returns 取消注册函数
   */
  const register = (
    definition: CordisToolDefinitionLike,
    options: CordisToolRegistrationOptions = {},
  ): (() => void) => {
    const name = typeof definition?.name === 'string' ? definition.name.trim() : '';
    if (!TOOL_NAME_PATTERN.test(name)) {
      throw new Error(`invalid cordis tool name "${name || '(empty)'}"`);
    }
    if (name === RESERVED_TOOL_NAME) {
      throw new Error(`tool name "${RESERVED_TOOL_NAME}" is reserved and cannot be registered`);
    }
    if (typeof definition.execute !== 'function') {
      throw new TypeError(`cordis tool "${name}" must declare execute()`);
    }
    if (local.has(name)) {
      throw new Error(`cordis tool "${name}" already registered by plugin "${pluginId}"`);
    }
    // info 先投影到宿主贡献注册表/执行表（全局同名冲突 fail-loud），失败不留本地记录
    const disposeProjection = projectCordisTool({
      pluginId,
      name,
      description: typeof definition.description === 'string' ? definition.description : '',
      inputSchema: normalizeCordisToolParameters(definition.parameters),
      definition,
    });
    local.set(name, { definition, when: options.when });

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      local.delete(name);
      disposeProjection();
    };
  };

  /**
   * 读取工具定义（步骤条件工具在无 toolSet 时不可执行）
   *
   * @param name 工具名
   * @returns 工具定义
   */
  const get = (name: string): CordisToolDefinitionLike | undefined => local.get(name)?.definition;

  /**
   * 读取可执行定义（无条件工具即可执行）
   *
   * @param name 工具名
   * @returns 工具定义或 undefined
   */
  const executable = (name: string): CordisToolDefinitionLike | undefined => {
    const record = local.get(name);
    return record && record.when === undefined ? record.definition : undefined;
  };

  /**
   * 列出全部可见定义
   *
   * @returns 定义数组
   */
  const definitions = (): CordisToolDefinitionLike[] =>
    [...local.values()].map((record) => record.definition);

  /**
   * 投影模型可见 schema（仅 name/description/parameters）
   *
   * @returns schema 数组
   */
  const schemas = (): CordisToolSchemaItem[] =>
    definitions().map((definition) => ({
      name: definition.name,
      description: definition.description ?? '',
      parameters: normalizeCordisToolParameters(definition.parameters),
    }));

  /**
   * 限制可见工具（本实现按本插件范围过滤，跨插件限制由宿主负责）
   *
   * @param filter allow/deny 名单
   * @returns 取消限制函数
   */
  const restrict = (filter: { allow?: readonly string[]; deny?: readonly string[] }): (() => void) => {
    const snapshot = new Map(local);
    const allow = filter.allow ? new Set(filter.allow) : undefined;
    const deny = filter.deny ? new Set(filter.deny) : undefined;
    // info 同步收窄本插件视图与宿主执行表（仅收窄视图会让被限制工具仍可被宿主执行）
    for (const name of [...local.keys()]) {
      if ((allow && !allow.has(name)) || (deny && deny.has(name))) {
        local.delete(name);
        executableTools.delete(toolKey(pluginId, name));
      }
    }
    return () => {
      local.clear();
      for (const [name, record] of snapshot) {
        local.set(name, record);
        executableTools.set(toolKey(pluginId, name), { pluginId, definition: record.definition });
      }
    };
  };

  /**
   * 解析本步可用工具集（评估 when 条件）
   *
   * @param context 步骤上下文
   * @returns 已准入工具名集合与 dispose
   */
  const resolve = async (
    context: unknown,
  ): Promise<{ dispose: () => void; view: () => ReadonlyMap<string, CordisToolDefinitionLike> }> => {
    const admitted = new Map<string, CordisToolDefinitionLike>();
    for (const [name, record] of local) {
      const enabled = record.when === undefined ? true : await record.when(context);
      if (enabled) admitted.set(name, record.definition);
    }
    let closed = false;
    return {
      dispose: () => {
        closed = true;
      },
      view: () => (closed ? new Map() : admitted),
    };
  };

  /**
   * 注册拒绝型 guard
   *
   * @param guard 拒绝判定函数
   * @returns 取消注册函数
   */
  const guard = (fn: CordisToolGuard): (() => void) => {
    guards.add(fn);
    return () => {
      guards.delete(fn);
    };
  };

  /**
   * 依次执行 guard（首个拒绝即返回）
   *
   * @param exec 执行信息
   * @returns 拒绝原因；无拒绝返回 undefined
   */
  const checkGuards = (exec: unknown): { reason: string } | undefined => {
    for (const fn of guards) {
      const denial = fn(exec);
      if (denial !== undefined) {
        return typeof denial === 'string' ? { reason: denial } : denial;
      }
    }
    return undefined;
  };

  /**
   * 注入执行器（宿主提供，用于步骤级批量派发）
   *
   * @param next 执行器
   * @returns 取消注册函数
   */
  const setExecutor = (next: unknown): (() => void) => {
    if (executor !== undefined) {
      throw new Error('only one tool executor may be registered per plugin');
    }
    executor = next;
    return () => {
      executor = undefined;
    };
  };

  /**
   * 委派批量执行给已注入执行器（未注入显式报错）
   *
   * @param input 批量入参
   * @returns 执行器结果
   */
  const execute = async (input: unknown): Promise<unknown> => {
    const provider = executor as { execute?: (value: unknown) => Promise<unknown> } | undefined;
    if (!provider || typeof provider.execute !== 'function') {
      throw new Error('tool executor is not available for this plugin');
    }
    return provider.execute(input);
  };

  return {
    register,
    get,
    executable,
    definitions,
    schemas,
    restrict,
    resolve,
    guard,
    checkGuards,
    setExecutor,
    execute,
  };
}

/**
 * 归一参数 schema（缺省为空 object schema）
 *
 * @param parameters 原始参数声明
 * @returns JSON Schema object 节点
 */
export function normalizeCordisToolParameters(
  parameters: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) {
    return { type: 'object', properties: {} };
  }
  if (parameters.type === 'object') {
    return parameters;
  }
  return { type: 'object', properties: parameters };
}

/**
 * 回收某插件的全部工具（运行时卸载时调用）
 *
 * @param pluginId 插件 id
 */
export function disposeCordisTools(pluginId: string): void {
  const names = toolNamesByPlugin.get(pluginId);
  if (!names) {
    return;
  }
  for (const name of names) {
    executableTools.delete(toolKey(pluginId, name));
  }
  toolNamesByPlugin.delete(pluginId);
}

/**
 * 清空全部工具表（运行时整体关闭时调用，避免重启后同名注册冲突）
 */
export function resetCordisTools(): void {
  executableTools.clear();
  toolNamesByPlugin.clear();
}
