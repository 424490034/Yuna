/**
 * repeatToolReminderCore — 连续重复工具调用提醒纯状态机（洋葱圈 Core 层）。
 *
 * 在工具执行结果返回后观察调用链：同一工具 + 同一规范化参数连续出现达到阈值时
 * 产出提醒文本（首个阈值温和提醒，后续阈值给出详细工具名/次数/参数预览），
 * 不否决也不改写调用本身。等待/观察类工具成功调用会清空调用链，失败调用照常计数；
 * 用户输入（新轮/steer）由调用方显式重置状态。未匹配 include 或被 exclude 命中的工具
 * 对链透明（既不计数也不重置）。
 */

/** 连续重复提醒配置（全部可选，缺省取宿主默认档） */
export interface RepeatToolReminderConfig {
  /** 触发提醒的连续次数阈值（默认 [3, 5, 8]，须为 >=2 的不重复整数） */
  thresholds?: number[];
  /** 参与计数的工具名通配模式（空数组表示全部工具） */
  include?: string[];
  /** 透明跳过的工具名通配模式（既不计数也不重置） */
  exclude?: string[];
  /** 成功调用后清空调用链的工具名通配模式（等待/任务输出/提问等观察类工具） */
  restartCountAfter?: string[];
  /** 详细提醒中引用的规范化参数最大字符数（默认 500） */
  argumentsPreviewChars?: number;
}

/** 校验并编译后的重复提醒配置 */
export interface ResolvedRepeatToolReminderConfig {
  /** 升序阈值列表（首项为温和提醒档） */
  thresholds: number[];
  /** 阈值集合（观察时 O(1) 判定） */
  thresholdSet: Set<number>;
  /** include 通配正则列表（锚定整名匹配） */
  includePatterns: RegExp[];
  /** exclude 通配正则列表 */
  excludePatterns: RegExp[];
  /** restartCountAfter 通配正则列表 */
  restartPatterns: RegExp[];
  /** 参数预览字符上限 */
  argumentsPreviewChars: number;
}

/** 宿主默认配置：阈值 3/5/8，排除待办/任务/目标更新工具，等待类调用成功即清链 */
export const DEFAULT_REPEAT_TOOL_REMINDER_CONFIG: Required<RepeatToolReminderConfig> = {
  thresholds: [3, 5, 8],
  include: [],
  exclude: ['todo_write', 'team_task_update', 'update_goal'],
  restartCountAfter: ['wait_agent', 'job_output', 'ask_user_question'],
  argumentsPreviewChars: 500,
};

/** 首个阈值命中的温和提醒文本 */
export const GENTLE_REPEAT_TOOL_REMINDER =
  'You are repeating the exact same tool call with identical arguments. ' +
  'Carefully analyze the previous result before calling again: if the task is ' +
  'not complete, try a different approach or different arguments instead of ' +
  'repeating the call.';

/** 一次工具调用观察入参 */
export interface RepeatToolReminderObservation {
  /** 工具名 */
  toolName: string;
  /** 工具调用参数（任意 JSON 值域） */
  args: unknown;
  /** 调用是否成功（失败调用照常计入链） */
  success: boolean;
}

/** 一次观察命中提醒 */
export interface RepeatToolReminderHit {
  /** 注入模型上下文的提醒文本 */
  text: string;
  /** 当前连续调用次数 */
  count: number;
  /** 命中的阈值 */
  threshold: number;
  /** gentle=首档温和提醒 / detailed=后续详细提醒 */
  kind: 'gentle' | 'detailed';
}

/** 重复提醒检测器接口 */
export interface RepeatToolReminderDetector {
  /** 观察一次工具调用结果（未命中返回 null） */
  observe: (observation: RepeatToolReminderObservation) => RepeatToolReminderHit | null;
  /** 清空当前调用链（用户输入/turn 开始时调用） */
  reset: () => void;
  /** 读取当前链状态快照（测试/观测用） */
  snapshot: () => { key: string; count: number } | null;
}

/** 校验阈值配置并返回升序副本（空/非法/重复直接抛错，不静默降级） */
export function validateRepeatToolReminderThresholds(values: readonly number[]): number[] {
  if (values.length === 0) {
    throw new Error('repeat-tool-reminder: `thresholds` must not be empty');
  }
  for (const value of values) {
    if (!Number.isInteger(value) || value < 2) {
      throw new Error(
        `repeat-tool-reminder: invalid threshold ${value} — every threshold must be an integer >= 2`,
      );
    }
  }
  if (new Set(values).size !== values.length) {
    throw new Error('repeat-tool-reminder: `thresholds` must not contain duplicates');
  }
  return [...values].sort((a, b) => a - b);
}

/** 将 `*` 通配模式编译为锚定正则（其余正则元字符按字面量匹配） */
export function wildcardToAnchoredRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, String.raw`\$&`);
  return new RegExp(`^${escaped.replaceAll('*', '.*')}$`);
}

/** 递归按键名排序 JSON 值（对象键序不同但语义相同的参数规范化结果一致） */
function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortJsonValue(record[key]);
    }
    return sorted;
  }
  return value;
}

/** 规范化工具参数为字符串：深键排序后 JSON 序列化 */
export function canonicalizeToolArguments(args: unknown): string {
  try {
    return JSON.stringify(sortJsonValue(args)) ?? 'null';
  } catch {
    return String(args);
  }
}

/** 参数预览：超过上限时头截断并标注省略字符数（检测键始终使用完整规范化串） */
export function previewToolArguments(canonical: string, cap: number): string {
  const points = Array.from(canonical);
  if (points.length <= cap) {
    return canonical;
  }
  return `${points.slice(0, cap).join('')}… (+${points.length - cap} more chars)`;
}

/** 构造后续阈值的详细提醒文本 */
export function buildDetailedRepeatToolReminder(
  toolName: string,
  count: number,
  canonicalArguments: string,
): string {
  return (
    'Repeated tool call detected:\n' +
    `- tool: ${toolName}\n` +
    `- consecutive_calls: ${count}\n` +
    `- arguments: ${canonicalArguments}\n` +
    'The repeated calls are not making progress. Do not call this tool with ' +
    'these exact arguments again. Inspect the latest result and choose a ' +
    'different action, different arguments, or finish the task if enough ' +
    'evidence has been gathered.'
  );
}

/** 解析并校验配置（缺省合并宿主默认档；非法配置立刻抛错） */
export function resolveRepeatToolReminderConfig(
  config: RepeatToolReminderConfig = {},
): ResolvedRepeatToolReminderConfig {
  const thresholds = validateRepeatToolReminderThresholds(
    config.thresholds ?? DEFAULT_REPEAT_TOOL_REMINDER_CONFIG.thresholds,
  );
  const argumentsPreviewChars =
    config.argumentsPreviewChars ?? DEFAULT_REPEAT_TOOL_REMINDER_CONFIG.argumentsPreviewChars;
  if (!Number.isInteger(argumentsPreviewChars) || argumentsPreviewChars < 1) {
    throw new Error(
      `repeat-tool-reminder: invalid argumentsPreviewChars ${argumentsPreviewChars} — must be an integer >= 1`,
    );
  }
  const include = config.include ?? DEFAULT_REPEAT_TOOL_REMINDER_CONFIG.include;
  const exclude = config.exclude ?? DEFAULT_REPEAT_TOOL_REMINDER_CONFIG.exclude;
  const restartCountAfter =
    config.restartCountAfter ?? DEFAULT_REPEAT_TOOL_REMINDER_CONFIG.restartCountAfter;
  return {
    thresholds,
    thresholdSet: new Set(thresholds),
    includePatterns: include.map(wildcardToAnchoredRegExp),
    excludePatterns: exclude.map(wildcardToAnchoredRegExp),
    restartPatterns: restartCountAfter.map(wildcardToAnchoredRegExp),
    argumentsPreviewChars,
  };
}

/**
 * 创建重复调用提醒检测器实例。
 * 单一链状态：与上一链 key 相同则计数递增，否则重置为 1；等待类成功调用清链；
 * 未纳入跟踪的工具对链透明。
 */
export function createRepeatToolReminderDetector(
  config: RepeatToolReminderConfig = {},
): RepeatToolReminderDetector {
  const resolved = resolveRepeatToolReminderConfig(config);
  let chain: { key: string; count: number } | null = null;

  /** 判定工具名是否参与计数（include 为空视为全部；exclude 命中则透明跳过） */
  const isTracked = (toolName: string): boolean => {
    if (
      resolved.includePatterns.length > 0 &&
      !resolved.includePatterns.some((pattern) => pattern.test(toolName))
    ) {
      return false;
    }
    return !resolved.excludePatterns.some((pattern) => pattern.test(toolName));
  };

  return {
    observe(observation) {
      // 等待/观察类工具成功调用：清空链且不计数（优先于 include/exclude 判定）
      if (
        observation.success &&
        resolved.restartPatterns.some((pattern) => pattern.test(observation.toolName))
      ) {
        chain = null;
        return null;
      }
      if (!isTracked(observation.toolName)) {
        return null;
      }
      const canonical = canonicalizeToolArguments(observation.args);
      const key = JSON.stringify([observation.toolName, canonical]);
      const count = chain !== null && chain.key === key ? chain.count + 1 : 1;
      chain = { key, count };
      if (!resolved.thresholdSet.has(count)) {
        return null;
      }
      const isGentle = count === resolved.thresholds[0];
      return {
        text: isGentle
          ? GENTLE_REPEAT_TOOL_REMINDER
          : buildDetailedRepeatToolReminder(
              observation.toolName,
              count,
              previewToolArguments(canonical, resolved.argumentsPreviewChars),
            ),
        count,
        threshold: count,
        kind: isGentle ? 'gentle' : 'detailed',
      };
    },
    reset() {
      chain = null;
    },
    snapshot() {
      return chain ? { ...chain } : null;
    },
  };
}
