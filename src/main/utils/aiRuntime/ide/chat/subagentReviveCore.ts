/**
 * 子代理复活（由持久化会话初始化重建可续跑定义）
 *
 * 口径：
 * - 复活需要的全部信息都来自持久化的会话初始化（任务、系统提示、工具名单）；
 * - 工具在当前会话已不可用时**不复活**（避免派生出一个用不了工具的代理）；
 * - 任务为空 / 工具名单为空同样不复活，并给出可读原因。
 */

/** 持久化会话初始化 */
export interface PersistedSessionInit {
  /** 系统提示（字符串或分段） */
  systemPrompt?: string | string[];
  /** 初始任务 */
  task: string;
  /** 可用工具名单 */
  tools: readonly string[];
  /** 结构化输出 schema（可选） */
  outputSchema?: unknown;
}

/** 复活后的代理定义 */
export interface RevivedAgentDefinition {
  /** 代理名（展示用） */
  name: string;
  /** 系统提示 */
  systemPrompt: string[];
  /** 任务 */
  task: string;
  /** 可用工具 */
  tools: string[];
  /** 是否可续跑 */
  resumable: boolean;
  /** 不可续跑原因 */
  reason?: string;
}

/** 复活工厂选项 */
export interface ReviverFactoryOptions {
  /** 判定工具当前是否可用 */
  isToolAvailable: (name: string) => boolean;
  /** 当前时间（毫秒，用于命名去重；可注入） */
  now?: () => number;
}

/**
 * 由持久化初始化构造代理定义
 *
 * @param displayName 展示名
 * @param init 持久化初始化
 * @param isToolAvailable 工具可用性判定
 * @returns 复活定义
 */
export function persistedAgentDefinition(
  displayName: string,
  init: PersistedSessionInit,
  isToolAvailable: (name: string) => boolean,
): RevivedAgentDefinition {
  const systemPrompt = Array.isArray(init.systemPrompt)
    ? [...init.systemPrompt]
    : init.systemPrompt
      ? [init.systemPrompt]
      : [];
  const tools = [...init.tools];
  const task = init.task.trim();

  /** 组装不可续跑结论 */
  const blocked = (reason: string): RevivedAgentDefinition => ({
    name: displayName,
    systemPrompt,
    task,
    tools,
    resumable: false,
    reason,
  });

  if (!task) {
    return blocked('任务为空，无法续跑');
  }
  if (tools.length === 0) {
    return blocked('工具名单为空，无法续跑');
  }
  const missing = tools.filter((tool) => !isToolAvailable(tool));
  if (missing.length > 0) {
    return blocked(`工具已不可用：${missing.join(', ')}`);
  }
  return { name: displayName, systemPrompt, task, tools, resumable: true };
}

/**
 * 创建复活工厂
 *
 * @param options 工厂选项
 * @returns 复活函数（输入展示名与持久化初始化）
 */
export function createPersistedSubagentReviverFactory(
  options: ReviverFactoryOptions,
): (displayName: string, init: PersistedSessionInit) => RevivedAgentDefinition {
  const now = options.now ?? Date.now;
  return (displayName: string, init: PersistedSessionInit): RevivedAgentDefinition => {
    const definition = persistedAgentDefinition(displayName, init, options.isToolAvailable);
    // info 展示名补时间戳，避免同批复活出现重名（与 omp 的命名去重目标一致）
    return { ...definition, name: definition.resumable ? `${displayName}@${now()}` : displayName };
  };
}

/**
 * 批量规划复活（可续跑 / 不可续跑分离）
 *
 * @param items 持久化任务
 * @param revive 单条复活函数
 * @returns 分离结果
 */
export function planReviveBatch(
  items: readonly { displayName: string; init: PersistedSessionInit }[],
  revive: (displayName: string, init: PersistedSessionInit) => RevivedAgentDefinition,
): { resumable: RevivedAgentDefinition[]; discarded: RevivedAgentDefinition[] } {
  const resumable: RevivedAgentDefinition[] = [];
  const discarded: RevivedAgentDefinition[] = [];
  for (const item of items) {
    const definition = revive(item.displayName, item.init);
    if (definition.resumable) {
      resumable.push(definition);
    } else {
      discarded.push(definition);
    }
  }
  return { resumable, discarded };
}
