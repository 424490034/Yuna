/**
 * toolArgumentsCore — 派发前工具调用参数校验与 id 修复纯核心（#34 报错恢复管线补差）
 *
 * 口径（蓝本 tool-arguments.ts + agent-loop id 修复语义等价移植）：
 * - 参数校验：lenient 工具在 schema 违规时保留未知根键（keepUnknownRootKeys 语义）
 *   但剥离内部哨兵（__parseError/__rawJson）；**provider 流解析失败哨兵（__parseError
 *   来自 parsed 来源）永不 lenient——强制抛错**；模型写入载荷（payload 来源）中的
 *   伪造哨兵仅剥离不抛；strict 工具一律抛错不修复；
 * - id 修复先于快照：恢复轮携带的重复 toolCallId 在合成快照/重放前统一修复为唯一
 *   （追加序号后缀），保证 history/事件/持久化/provider 重放全消费方拿到一致 id；
 *   与历史已消费 id 冲突同样修复。
 *
 * 零运行时依赖（不感知 SDK 类型），供 ideChatService 派发面与单测共享。
 */

import { formatExpectedToolParameters } from './strictToolValidation';

/** 工具调用载荷最小形状（与 SDK ToolCall 解耦） */
export interface ToolCallPayload {
  /** 调用 id */
  toolCallId: string;
  /** 工具名 */
  toolName: string;
  /** 参数（对象形态为常规；畸形形态走 lenient 兜底） */
  arguments: unknown;
}

/** 工具参数校验规格（项目工具面最小形状） */
export interface AgentToolArgumentSpec {
  /** 工具名 */
  name: string;
  /** 严格校验（false 且 lenientArgValidation 时走修复路径） */
  strict?: boolean;
  /** lenient 参数校验（保留未知根键的宽容工具） */
  lenientArgValidation?: boolean;
  /** 必填根键 */
  requiredKeys?: readonly string[];
  /** 允许的根键（undefined = 不做键白名单判定） */
  allowedKeys?: readonly string[];
}

/** 参数来源：parsed = provider 流解析产出（__parseError 为真解析失败哨兵）；payload = 模型写入载荷（哨兵为伪造） */
export type ToolArgumentSource = 'parsed' | 'payload';

/** 内部哨兵键集合 */
const SENTINEL_KEYS = ['__parseError', '__rawJson'] as const;

/**
 * 解析工具参数 JSON 字符串，容忍完整值后多余的收尾括号。
 * 弱模型常把完整对象再闭合一次（如 `{"a":1}}`、`[1,2]]`），标准解析会判失败；
 * 逐层剥掉尾部 `}`/`]` 后重试，命中首个可解析前缀即返回，无法修复时抛原始解析错误。
 *
 * @param raw 参数 JSON 文本
 * @returns 解析后的值（对象/数组/标量均可）
 * @throws 无法修复时的原始 SyntaxError
 */
export function parseToolArgumentsJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch (originalError) {
    // info 仅在完整值尾部多余收尾括号时保守重试，避免掩盖真正的结构错误
    let candidate = raw.trimEnd();
    while (candidate.length > 0 && (candidate.endsWith('}') || candidate.endsWith(']'))) {
      candidate = candidate.slice(0, -1).trimEnd();
      if (!candidate) {
        break;
      }
      try {
        return JSON.parse(candidate) as unknown;
      } catch {
        // info 继续剥离下一层收尾括号
      }
    }
    throw originalError;
  }
}

/** 判定值是否为普通对象（排除数组与 null） */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 剥离内部哨兵键（返回浅拷贝；无哨兵时原样返回） */
function withoutSentinels(args: Record<string, unknown>): Record<string, unknown> {
  if (!SENTINEL_KEYS.some((key) => Object.hasOwn(args, key))) {
    return args;
  }
  const stripped = { ...args };
  for (const key of SENTINEL_KEYS) {
    delete stripped[key];
  }
  return stripped;
}

/** 校验错误（携带工具名与违规说明） */
function validationError(spec: AgentToolArgumentSpec, message: string): Error {
  return new Error(`Invalid arguments for tool "${spec.name}": ${message}`);
}

/**
 * 校验工具调用参数（#34 语义）：
 * 1. 必填键缺失 → 一律抛错（strict 与 lenient 一致）；
 * 2. strict 工具（或未声明 lenient）未知键/违规 → 抛错不修复；
 * 3. lenient 工具 schema 违规 → 保留未知根键返回（剥离内部哨兵）；
 * 4. **__parseError 哨兵来自 provider 流（parsed 来源）永不 lenient**：强制抛错；
 *    payload 来源（模型写入载荷）仅剥离伪造哨兵后放行。
 *
 * @param spec 工具校验规格
 * @param toolCall 工具调用载荷
 * @param source 参数来源（缺省 parsed）
 * @returns 校验后参数（lenient 修复形态或原对象）
 * @throws 校验失败（strict 违规 / 必填缺失 / parsed 来源 __parseError）
 */
export function validateAgentToolArguments(
  spec: AgentToolArgumentSpec,
  toolCall: ToolCallPayload,
  source: ToolArgumentSource = 'parsed',
): unknown {
  const args = toolCall.arguments;
  const lenient = spec.lenientArgValidation === true && spec.strict !== true;

  // info 非对象参数：lenient 原样放行（内层自行拒答），strict 抛错
  if (!isPlainRecord(args)) {
    if (lenient) {
      return args;
    }
    throw validationError(spec, `expected a JSON object, got ${Array.isArray(args) ? 'array' : typeof args}`);
  }

  // info provider 流真解析失败哨兵：永不 lenient，抛错并附重试指引（调用方转错误结果回灌模型）
  if (source === 'parsed' && Object.hasOwn(args, '__parseError')) {
    const parseError = String(args['__parseError']);
    throw validationError(
      spec,
      [
        `provider stream produced malformed arguments: ${parseError}`,
        'Re-issue the intended call through the native function/tool-calling interface, with arguments as a JSON object matching the tool schema.',
        'Do not write the call as fenced or plain-text pseudo-code, and do not repeat the same malformed payload.',
      ].join(' '),
    );
  }

  // info 必填键缺失：strict 与 lenient 一致抛错（哨兵剥离后判定）
  const cleaned = withoutSentinels(args);
  const missing = (spec.requiredKeys ?? []).filter((key) => !(key in cleaned));
  if (missing.length > 0) {
    throw validationError(spec, `missing required key(s): ${missing.join(', ')}${expectedSuffix(spec)}`);
  }

  // info 键白名单违规：lenient 保留未知根键放行（剥离哨兵），strict 抛错
  if (spec.allowedKeys !== undefined) {
    const allowed = new Set(spec.allowedKeys);
    const unknownKeys = Object.keys(cleaned).filter((key) => !allowed.has(key));
    if (unknownKeys.length > 0) {
      if (!lenient) {
        throw validationError(spec, `unknown key(s): ${unknownKeys.join(', ')}${expectedSuffix(spec)}`);
      }
      return cleaned;
    }
  }
  return lenient ? cleaned : args;
}

/**
 * 构造「期望参数清单」错误后缀：参数名问题（缺失/未知）时一次性列出全部根参数，
 * 让模型一次重试即可纠正；无可列项时返回空串。
 * @param spec 工具校验规格
 */
function expectedSuffix(spec: AgentToolArgumentSpec): string {
  const expected = formatExpectedToolParameters(spec.allowedKeys, spec.requiredKeys);
  return expected ? `; expected parameters: ${expected}` : '';
}

/**
 * 修复恢复轮工具调用的重复/冲突 id（先于快照与重放执行）：
 * - 首见 id 保留原值；重复者追加 `-2`/`-3` 序号后缀直至唯一；
 * - occupied 集合提供历史已消费 id（跨轮冲突同样避让）；
 * - 返回新数组，不原地改写入参（调用方以返回集作快照真相，全消费方一致）。
 *
 * @param calls 待修复调用列表
 * @param occupied 已消费 id 集合（缺省空集；不含本轮首见 id）
 * @returns 修复后的新调用数组
 */
export function ensureUniqueToolCallIds(
  calls: readonly ToolCallPayload[],
  occupied?: ReadonlySet<string>,
): ToolCallPayload[] {
  const seen = new Set<string>(occupied ?? []);
  return calls.map((call) => {
    let id = call.toolCallId;
    if (!seen.has(id)) {
      seen.add(id);
      return call;
    }
    let suffix = 2;
    while (seen.has(`${call.toolCallId}-${suffix}`)) {
      suffix += 1;
    }
    id = `${call.toolCallId}-${suffix}`;
    seen.add(id);
    return { ...call, toolCallId: id };
  });
}
