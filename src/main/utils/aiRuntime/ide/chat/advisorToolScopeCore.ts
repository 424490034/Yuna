/**
 * advisorToolScopeCore — advisor 工具执行作用域纯核心（无 IO）。
 *
 * 职责：按 advisor 名册收敛工具名；把工具执行绑定到 advisor 独立中止信号；
 * 为同一轮审阅的兄弟工具调用注入批次上下文（批次 id / 可用工具名 / 调用 id）。
 * 不改变工具定义本身，只在执行边界做作用域收敛。
 */

/** advisor 工具执行时注入的作用域上下文（工具可从 options 读取） */
export interface AdvisorToolExecutionScope {
  /** 本轮审阅批次 id */
  batchId: string;
  /** 本轮 advisor 可用工具名（已收敛） */
  toolNames: string[];
  /** 本次调用 id（AI SDK 提供；缺省空串） */
  toolCallId: string;
  /** advisor 独立中止信号 */
  signal: AbortSignal;
}

/** advisor 工具执行选项（在 AI SDK 选项上追加 advisorScope） */
export interface AdvisorToolExecutionOptions {
  /** 调用级中止信号 */
  abortSignal?: AbortSignal;
  /** 调用 id */
  toolCallId?: string;
  /** advisor 作用域上下文 */
  advisorScope?: AdvisorToolExecutionScope;
  /** 其余 AI SDK 透传字段 */
  [key: string]: unknown;
}

/** advisor 工具最小执行面（与 AI SDK 工具条目结构兼容） */
export interface AdvisorToolLike {
  /** 工具执行函数 */
  execute?: (input: unknown, options: AdvisorToolExecutionOptions) => unknown;
  /** 其余工具字段原样透传 */
  [key: string]: unknown;
}

/** advisor 工具作用域（由装配侧按轮构建） */
export interface AdvisorToolScope {
  /** 本轮审阅批次 id */
  batchId: string;
  /** 本轮 advisor 可用工具名 */
  toolNames: readonly string[];
  /** advisor 独立中止信号 */
  signal: AbortSignal;
}

/** 组合多个中止信号（运行环境缺失 AbortSignal.any 时手工合流） */
function anySignal(signals: readonly AbortSignal[]): AbortSignal {
  const nativeAny = (AbortSignal as unknown as {
    any?: (items: AbortSignal[]) => AbortSignal;
  }).any;
  if (typeof nativeAny === 'function') {
    return nativeAny([...signals]);
  }
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort();
      break;
    }
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return controller.signal;
}

/**
 * 收敛 advisor 可用工具名：优先名册声明（大小写不敏感匹配实际工具名），
 * 未声明时按默认白名单；结果去重保序，且只保留实际存在的工具。
 * @param available 当前工具集的实际工具名
 * @param configured 名册声明工具名（空数组表示未声明）
 * @param fallback 未声明时的默认白名单
 * @returns 收敛后的工具名
 */
export function resolveAdvisorToolNames(
  available: readonly string[],
  configured: readonly string[],
  fallback: readonly string[],
): string[] {
  const requested = configured.length > 0 ? configured : fallback;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of requested) {
    const wanted = String(raw ?? '').trim().toLowerCase();
    if (!wanted) {
      continue;
    }
    const hit = available.find((name) => name.toLowerCase() === wanted);
    if (!hit || seen.has(hit)) {
      continue;
    }
    seen.add(hit);
    out.push(hit);
  }
  return out;
}

/**
 * 按工具名顺序挑选工具（缺失名字跳过，输出保持入参顺序）。
 * @param tools 全量工具集
 * @param names 要挑选的工具名
 * @returns 挑选后的工具集
 */
export function pickAdvisorTools<T>(
  tools: Readonly<Record<string, T>>,
  names: readonly string[],
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const name of names) {
    const tool = tools[name];
    if (tool !== undefined) {
      out[name] = tool;
    }
  }
  return out;
}

/**
 * 把工具执行绑定到 advisor 作用域：
 * - 作用域已中止时直接抛出，不再启动工具；
 * - 调用级中止信号与 advisor 信号合流后交给工具；
 * - 向工具注入批次上下文（batchId / toolNames / toolCallId / signal）。
 * @param tools 已挑选的 advisor 工具集
 * @param scope 本轮 advisor 作用域
 * @returns 包装后的工具集（定义字段原样保留）
 */
export function scopeAdvisorTools<T extends AdvisorToolLike>(
  tools: Readonly<Record<string, T>>,
  scope: AdvisorToolScope,
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [name, tool] of Object.entries(tools)) {
    const execute = tool.execute;
    if (typeof execute !== 'function') {
      out[name] = tool;
      continue;
    }
    const scoped = {
      ...tool,
      execute: (input: unknown, options?: AdvisorToolExecutionOptions): unknown => {
        if (scope.signal.aborted) {
          throw new Error(`advisor tool aborted: ${name}`);
        }
        const callOptions = options ?? {};
        const abortSignal = callOptions.abortSignal
          ? anySignal([callOptions.abortSignal, scope.signal])
          : scope.signal;
        const advisorScope: AdvisorToolExecutionScope = {
          batchId: scope.batchId,
          toolNames: [...scope.toolNames],
          toolCallId: callOptions.toolCallId ?? '',
          signal: scope.signal,
        };
        return execute.call(tool, input, { ...callOptions, abortSignal, advisorScope });
      },
    };
    out[name] = scoped as T;
  }
  return out;
}
