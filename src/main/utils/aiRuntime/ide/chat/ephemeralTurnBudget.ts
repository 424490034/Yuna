/**
 * ephemeralTurnBudget — 旁路轮预算参数面纯核心
 *
 * 三个预算参数（与 omp 旁路临时单轮选项语义等价）：
 * - maxTokens：正整数输出 token 上限，超预算时输出上限按较小值收敛（预算型思考模型上等效关闭可选思考）；
 * - minimizeEffort：以模型最低 effort 运行，走每消息 effort 控制（请求级 providerOptions），
 *   system 前缀不变以保持 prompt cache 命中；
 * - maxContextBytes：正整数 UTF-8 字节上限，序列化后的 provider 上下文超限即在推理前拒绝。
 *
 * 预算键缺省未设置时全部禁用（零行为变更）；设置域为 agent 快照的旁路轮预算键组。
 * 零运行时依赖，供 ideChatService 旁路轮（停止边界折入轮）与单测共享。
 */

/** 旁路轮预算参数面 */
export interface EphemeralTurnBudget {
  /** 输出 token 上限（正整数；缺省不限制） */
  maxTokens?: number;
  /** provider 上下文 UTF-8 字节上限（正整数；缺省不限制） */
  maxContextBytes?: number;
  /** 以最低 effort 运行（每消息控制，不破坏 prompt cache；缺省关闭） */
  minimizeEffort?: boolean;
}

/** 上下文预算校验结果（两个分支均携带实际字节事实） */
export type EphemeralContextBudgetVerdict =
  | { ok: true; actualBytes: number }
  | { ok: false; actualBytes: number; reason: string };

/** 判定值是否为正安全整数 */
function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/**
 * 解析旁路轮预算参数面（宽松：非法值忽略，缺省全部禁用）
 *
 * @param snapshot agent 设置快照（asideTurnMaxTokens / asideTurnMaxContextBytes / asideTurnMinimizeEffort）
 * @returns 预算参数面
 */
export function resolveEphemeralTurnBudget(snapshot: Record<string, unknown>): EphemeralTurnBudget {
  const budget: EphemeralTurnBudget = {};
  if (isPositiveSafeInteger(snapshot.asideTurnMaxTokens)) {
    budget.maxTokens = snapshot.asideTurnMaxTokens;
  }
  if (isPositiveSafeInteger(snapshot.asideTurnMaxContextBytes)) {
    budget.maxContextBytes = snapshot.asideTurnMaxContextBytes;
  }
  if (snapshot.asideTurnMinimizeEffort === true) {
    budget.minimizeEffort = true;
  }
  return budget;
}

/**
 * 推理前上下文字节校验：序列化后的 provider 上下文（system + 消息）超预算即拒绝
 *
 * @param params systemText system 线上文本；messages 待发送消息集合；maxContextBytes 字节上限
 * @returns 放行或拒绝（拒绝附实际字节与原因）
 */
export function assertEphemeralContextWithinBudget(params: {
  systemText?: string;
  messages: readonly unknown[];
  maxContextBytes: number;
}): EphemeralContextBudgetVerdict {
  // 序列化后计量（UTF-8 字节口径，多字节字符不低估）
  const serialized = JSON.stringify({
    system: params.systemText ?? '',
    messages: params.messages,
  });
  const actualBytes = Buffer.byteLength(serialized, 'utf8');
  if (actualBytes > params.maxContextBytes) {
    return {
      ok: false,
      actualBytes,
      reason: `aside turn context ${actualBytes} bytes exceeds maxContextBytes=${params.maxContextBytes}; rejected before inference`,
    };
  }
  return { ok: true, actualBytes };
}

/**
 * 解析旁路轮输出 token 上限：预算上限存在时输出上限取两者较小值
 *
 * @param params configured 既有输出上限（可缺省）；budgetMaxTokens 预算上限（可缺省）
 * @returns 收敛后的输出上限（两者皆缺省时 undefined）
 */
export function resolveEphemeralMaxOutputTokens(params: {
  configured?: number;
  budgetMaxTokens?: number;
}): number | undefined {
  if (params.budgetMaxTokens === undefined) {
    return params.configured;
  }
  if (params.configured === undefined) {
    return params.budgetMaxTokens;
  }
  return Math.min(params.configured, params.budgetMaxTokens);
}

/**
 * 解析最低 effort 档位：minimizeEffort 开启时降档 low（每消息 thinking 档位控制，
 * system 前缀不变保持 prompt cache）；未开启返回 undefined 不注入
 *
 * @param params minimizeEffort 是否开启最低 effort
 * @returns thinking 档位（undefined = 不降档）
 */
export function resolveEphemeralEffortThinkingLevel(params: {
  minimizeEffort?: boolean;
}): 'low' | undefined {
  return params.minimizeEffort === true ? 'low' : undefined;
}
