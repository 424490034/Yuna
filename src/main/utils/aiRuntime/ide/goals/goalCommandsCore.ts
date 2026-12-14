/**
 * goalCommandsCore — /goal 用户命令通道核心（IDE /goal slash 通道等价面）
 * 内部经 goalModeHost 取线程绑定 GoalModeRuntime 执行迁移；
 * 回复文本保持既有中文格式（用户可见行为不变，design.md §2.6）
 */

import { GoalModeState } from './goalModeCore';

/** 命令执行结果（用户可见回复文本） */
export interface GoalCommandResult {
  /** 是否成功 */
  ok: boolean;
  /** 中文回复文本 */
  text: string;
}

/** 线程 goal 运行时宿主接口（goalModeHost.ts 实现注入；防 goals 模块内反向依赖） */
export interface GoalCommandDeps {
  /** 取线程 runtime（未接线/无 goal 返回 null） */
  runtimeFor(threadId: string): GoalModeRuntimeLike | null;
  /** 线程 workspaceId 解析（落库键） */
  workspaceIdFor(threadId: string): string;
  /** goal 档案行读取（list/show 数据源；goalModeStore 转发） */
  listStates(workspaceId: string): Promise<GoalModeState[]>;
  getStateById(goalId: string): Promise<GoalModeState | null>;
  /** start 成功后续跑派发回调（Task 3 接 goalContinuation 调度器；可空桩） */
  onGoalStarted?(threadId: string): void;
}

/** goal 运行时方法子集（命令通道实际消费面） */
export interface GoalModeRuntimeLike {
  createGoal(input: { objective: string; tokenBudget?: number }): Promise<GoalModeState>;
  resumeGoal(): Promise<GoalModeState>;
  pauseGoal(): Promise<GoalModeState | undefined>;
  /** 删除当前目标档案（无目标返回 undefined） */
  dropGoal(): Promise<GoalModeState['goal'] | undefined>;
  /** 调整 token 预算（undefined = 取消预算） */
  onBudgetMutated(newBudget: number | undefined): Promise<GoalModeState | undefined>;
  peekState(): GoalModeState | undefined;
}

/** 已知 goal 子命令集合（其余首词按目标原文处理） */
const GOAL_SUBCOMMANDS = new Set([
  'start',
  'set',
  'list',
  'show',
  'resume',
  'pause',
  'stop',
  'drop',
  'budget',
]);

/** 已知 goal 子命令（usage 之外的命令面） */
export type GoalSubcommand =
  | 'start'
  | 'set'
  | 'list'
  | 'show'
  | 'resume'
  | 'pause'
  | 'stop'
  | 'drop'
  | 'budget';

/** deps 单例（goalBoot 接线；缺省未接线态回复提示） */
let commandDeps: GoalCommandDeps | null = null;

/**
 * 注入命令层 deps（goalBoot 启动序列调用一次）
 * @param deps 宿主实现
 */
export function setGoalCommandDeps(deps: GoalCommandDeps): void {
  commandDeps = deps;
}

/**
 * 解析 /goal 命令文本（非 goal 前缀返回 null）
 * 已知子命令按子命令解析；首个词不是已知子命令时按裸目标原文处理（/goal <objective> 语义）
 * @param text 用户消息原文
 */
export function parseGoalCommand(text: string):
  | { sub: GoalSubcommand; arg: string }
  | { sub: 'usage'; arg: string }
  | null {
  const match = /^\/goal(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match) {
    return null;
  }
  const rest = (match[1] ?? '').trim();
  // info 裸 /goal：返回用法提示形态
  if (!rest) {
    return { sub: 'usage', arg: '' };
  }
  const spaceIndex = rest.indexOf(' ');
  const head = (spaceIndex < 0 ? rest : rest.slice(0, spaceIndex)).toLowerCase();
  const arg = spaceIndex < 0 ? '' : rest.slice(spaceIndex + 1).trim();
  if (GOAL_SUBCOMMANDS.has(head)) {
    return { sub: head as GoalSubcommand, arg };
  }
  // info 非子命令首词：整段视为目标原文（与裸 /goal <objective> 口径一致）
  return { sub: 'start', arg: rest };
}

/** 组装 goal 用法提示（覆盖命令通道全部入口） */
function usageText(): GoalCommandResult {
  return {
    ok: true,
    text: [
      '用法：',
      '- `/goal <目标描述>` 或 `/goal set <目标描述>` 设定目标（已存在则替换）',
      '- `/goal list` 查看全部目标',
      '- `/goal show [goalId]` 查看目标详情（省略 id 查看当前目标）',
      '- `/goal resume [goalId]` 恢复暂停的目标',
      '- `/goal pause` 或 `/goal stop` 暂停当前目标',
      '- `/goal drop` 删除当前目标',
      '- `/goal budget <token|off>` 调整或取消当前目标预算',
    ].join('\n'),
  };
}

/**
 * 执行 goal 子命令（用户通道唯一入口；chatRpc interceptGoalCommand 消费）
 * @param threadId 发布线程
 * @param sub 子命令
 * @param arg 参数
 */
export async function execGoalCommand(
  threadId: string,
  sub: string,
  arg: string,
): Promise<GoalCommandResult> {
  if (sub === 'usage') {
    return usageText();
  }
  if (!commandDeps) {
    return { ok: false, text: '目标框架未初始化，请稍后重试' };
  }
  switch (sub) {
    case 'start':
      return startCommand(threadId, arg);
    case 'set':
      return startCommand(threadId, arg, true);
    case 'list':
      return listCommand(commandDeps.workspaceIdFor(threadId));
    case 'show':
      return showCommand(threadId, arg);
    case 'resume':
      return resumeCommand(threadId, arg);
    case 'pause':
    case 'stop':
      return stopCommand(threadId);
    case 'drop':
      return dropCommand(threadId);
    case 'budget':
      return budgetCommand(threadId, arg);
    default:
      return usageText();
  }
}

/**
 * start/set：创建目标；set 或已存在未收口目标时先删除再创建
 * @param threadId 发布线程
 * @param arg 目标描述
 * @param replace 是否按 set 语义替换现有目标
 */
async function startCommand(
  threadId: string,
  arg: string,
  replace = false,
): Promise<GoalCommandResult> {
  if (!arg) {
    return { ok: false, text: '请提供目标描述：/goal <目标描述>' };
  }
  const runtime = commandDeps?.runtimeFor(threadId);
  if (!runtime) {
    return { ok: false, text: '目标运行时未就绪，请稍后重试' };
  }
  try {
    // info 解析可选 token 预算（/goal <描述> #预算 形态；IDE tokenBudget 参数等价）
    const { objective, tokenBudget } = parseStartArg(arg);
    const current = runtime.peekState();
    const hasUnsettledGoal =
      !!current?.goal &&
      current.goal.status !== 'dropped' &&
      current.goal.status !== 'complete';
    // info set 语义：替换现有目标；start 语义：已有目标时给冲突提示
    if (hasUnsettledGoal && !replace) {
      return {
        ok: false,
        text: `当前会话已有目标：${current?.goal.id ?? ''}（可 /goal set 替换、/goal pause 暂停或 /goal drop 删除）`,
      };
    }
    if (hasUnsettledGoal && replace) {
      await runtime.dropGoal();
    }
    const state = await runtime.createGoal(
      tokenBudget !== undefined ? { objective, tokenBudget } : { objective },
    );
    commandDeps?.onGoalStarted?.(threadId);
    return {
      ok: true,
      text: `${replace ? '目标已替换' : '目标模式已开启'}：${state.goal.id}\n目标：${state.goal.objective}${
        state.goal.tokenBudget !== undefined ? `\n预算：${state.goal.tokenBudget} tokens` : ''
      }`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, text: `目标创建失败：${message}` };
  }
}

/**
 * 解析 start 参数（描述 + 可选 #token 预算后缀）
 * @param arg /goal start 原始参数
 */
function parseStartArg(arg: string): { objective: string; tokenBudget?: number } {
  const match = /^(.*?)\s*#(\d+)\s*$/.exec(arg.trim());
  if (!match) {
    return { objective: arg.trim() };
  }
  return { objective: match[1].trim(), tokenBudget: Number(match[2]) };
}

/**
 * list：工作区全量列表（格式行保留既有形态）
 * @param workspaceId 工作区身份键
 */
async function listCommand(workspaceId: string): Promise<GoalCommandResult> {
  const goals = await commandDeps!.listStates(workspaceId);
  if (goals.length === 0) {
    return { ok: true, text: '当前工作区暂无目标（/goal start <描述> 开启）' };
  }
  return {
    ok: true,
    text: [
      `共 ${goals.length} 个目标：`,
      ...goals.map((g) =>
        `[${g.goal.id}] ${g.goal.status} ${g.goal.objective.slice(0, 30)} (已用 ${g.goal.tokensUsed} tokens${
          g.goal.tokenBudget !== undefined ? `/${g.goal.tokenBudget}` : ''
        })`,
      ),
    ].join('\n'),
  };
}

/**
 * show：单 goal 详情（省略 id 时查看线程当前目标）
 * @param threadId 发布线程
 * @param id goal id（可空=线程当前目标）
 */
async function showCommand(threadId: string, id: string): Promise<GoalCommandResult> {
  const resolvedId = id || commandDeps?.runtimeFor(threadId)?.peekState()?.goal.id;
  if (!resolvedId) {
    return { ok: false, text: '当前会话没有目标（/goal <目标描述> 开启）' };
  }
  const goal = await commandDeps!.getStateById(resolvedId);
  if (!goal) {
    return { ok: false, text: `目标不存在：${resolvedId}` };
  }
  return {
    ok: true,
    text: [
      `[${goal.goal.id}] ${goal.goal.status}`,
      `- 目标：${goal.goal.objective}`,
      `- 用量：${goal.goal.tokensUsed} tokens / ${goal.goal.timeUsedSeconds}s`,
      ...(goal.goal.tokenBudget !== undefined
        ? [`- 预算：${goal.goal.tokenBudget} tokens（剩余 ${Math.max(0, goal.goal.tokenBudget - goal.goal.tokensUsed)}）`]
        : []),
    ].join('\n'),
  };
}

/**
 * drop：删除线程当前目标档案（与 pause 区分：清除目标本身）
 * @param threadId 发布线程
 */
async function dropCommand(threadId: string): Promise<GoalCommandResult> {
  const runtime = commandDeps?.runtimeFor(threadId);
  if (!runtime) {
    return { ok: false, text: '目标运行时未就绪' };
  }
  try {
    const dropped = await runtime.dropGoal();
    if (!dropped) {
      return { ok: true, text: '当前会话无目标可删除' };
    }
    return { ok: true, text: `目标已删除：${dropped.id}\n目标：${dropped.objective}` };
  } catch (err) {
    return { ok: false, text: `目标删除失败：${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * resume：恢复线程暂停 goal（按 id 定向恢复或恢复线程挂载的最近暂停 goal）
 * @param threadId 发布线程
 * @param id goal id（可空=恢复线程最近暂停 goal）
 */
async function resumeCommand(threadId: string, id: string): Promise<GoalCommandResult> {
  if (!commandDeps) {
    return { ok: false, text: '目标框架未初始化' };
  }
  // info 无 id 时恢复线程最近 paused goal（IDE /goal resume 无参形态等价）
  if (!id) {
    const runtime = commandDeps.runtimeFor(threadId);
    if (!runtime) {
      return { ok: false, text: '目标运行时未就绪' };
    }
    try {
      const state = await runtime.resumeGoal();
      commandDeps.onGoalStarted?.(threadId);
      return { ok: true, text: `目标已恢复：${state.goal.id}` };
    } catch (err) {
      return { ok: false, text: `恢复失败：${err instanceof Error ? err.message : String(err)}` };
    }
  }
  return { ok: false, text: '恢复指定历史 goal 请在原会话执行 /goal resume（当前按线程挂载恢复）' };
}

/**
 * stop：暂停线程当前 goal（IDE pauseGoal 语义）
 * @param threadId 发布线程
 */
async function stopCommand(threadId: string): Promise<GoalCommandResult> {
  const runtime = commandDeps?.runtimeFor(threadId);
  if (!runtime) {
    return { ok: false, text: '目标运行时未就绪' };
  }
  const paused = await runtime.pauseGoal();
  if (!paused) {
    return { ok: true, text: '当前会话无进行中的目标' };
  }
  return { ok: true, text: `目标已暂停：${paused.goal.id}（/goal resume 恢复）` };
}

/**
 * budget：调整当前 goal 的 token 预算（off 取消预算）
 * @param threadId 发布线程
 * @param arg 预算值或 off
 */
async function budgetCommand(threadId: string, arg: string): Promise<GoalCommandResult> {
  const runtime = commandDeps?.runtimeFor(threadId);
  if (!runtime) {
    return { ok: false, text: '目标运行时未就绪' };
  }
  const text = arg.trim().toLowerCase();
  if (!text) {
    return { ok: false, text: '请提供预算：/goal budget <token|off>' };
  }
  let budget: number | undefined;
  if (text !== 'off') {
    const parsed = Number(text);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return { ok: false, text: '预算必须是正整数或 off' };
    }
    budget = parsed;
  }
  try {
    const state = await runtime.onBudgetMutated(budget);
    if (!state?.goal) {
      return { ok: false, text: '当前会话没有目标' };
    }
    const budgetText =
      state.goal.tokenBudget === undefined ? '已取消预算' : `预算：${state.goal.tokenBudget} tokens`;
    return {
      ok: true,
      text: `目标预算已更新：${state.goal.id}\n${budgetText}\n状态：${state.goal.status}`,
    };
  } catch (err) {
    return { ok: false, text: `预算更新失败：${err instanceof Error ? err.message : String(err)}` };
  }
}
