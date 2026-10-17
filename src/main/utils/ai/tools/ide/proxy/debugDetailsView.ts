// info debug（DAP）工具结果 details 解析：从 execute 返回值宽松提取结构化视图，永不抛错
// info 已知键清单覆盖 worker 返回的调试结果字段；解析失败一律回退 fallbackText

/** debug 结果按 action 语义分组（渲染层按组选择展示形态） */
export type DebugActionGroup =
  | 'session'
  | 'flow'
  | 'breakpoint'
  | 'inspect'
  | 'eval'
  | 'memory'
  | 'text';

/** debug 结构化视图（推送与渲染的统一载荷） */
export interface DebugStructuredView {
  /** action 语义分组 */
  group: DebugActionGroup;
  /** 本次调试 action 名 */
  action: string;
  /** 工具是否成功（isError 语义取反） */
  ok: boolean;
  /** 已知键结构化载荷（无可提取结构时为 null） */
  payload: Record<string, unknown> | null;
  /** 结构化缺失时的纯文本兜底（引擎 content text 拼接） */
  fallbackText: string;
}

/** 会话类 action（launch/attach/terminate/sessions） */
const SESSION_ACTIONS: ReadonlySet<string> = new Set(['launch', 'attach', 'terminate', 'sessions']);

/** 流控类 action（continue/step_over/step_in/step_out/pause） */
const FLOW_ACTIONS: ReadonlySet<string> = new Set(['continue', 'step_over', 'step_in', 'step_out', 'pause']);

/** 断点类 action（全部断点写操作与查询） */
const BREAKPOINT_ACTIONS: ReadonlySet<string> = new Set([
  'set_breakpoint',
  'remove_breakpoint',
  'set_instruction_breakpoint',
  'remove_instruction_breakpoint',
  'data_breakpoint_info',
  'set_data_breakpoint',
  'remove_data_breakpoint',
]);

/** 检查类 action（栈/作用域/变量/反汇编/源/模块） */
const INSPECT_ACTIONS: ReadonlySet<string> = new Set([
  'stack_trace',
  'threads',
  'scopes',
  'variables',
  'disassemble',
  'loaded_sources',
  'modules',
]);

/** 求值类 action */
const EVAL_ACTIONS: ReadonlySet<string> = new Set(['evaluate']);

/** 内存类 action（读写内存） */
const MEMORY_ACTIONS: ReadonlySet<string> = new Set(['read_memory', 'write_memory']);

/** 由 action 名推导语义分组（未知 action 落 text 兜底组） */
function groupOfAction(action: string): DebugActionGroup {
  if (SESSION_ACTIONS.has(action)) return 'session';
  if (FLOW_ACTIONS.has(action)) return 'flow';
  if (BREAKPOINT_ACTIONS.has(action)) return 'breakpoint';
  if (EVAL_ACTIONS.has(action)) return 'eval';
  if (MEMORY_ACTIONS.has(action)) return 'memory';
  if (INSPECT_ACTIONS.has(action)) return 'inspect';
  return 'text';
}

/** details 中可透传的已知结构键白名单（防未知形态整包泄漏） */
const KNOWN_DETAIL_KEYS = [
  'snapshot',
  'sessions',
  'threads',
  'stackFrames',
  'scopes',
  'variables',
  'sources',
  'modules',
  'evaluation',
  'breakpoints',
  'functionBreakpoints',
  'instructionBreakpoints',
  'dataBreakpoints',
  'dataBreakpointInfo',
  'disassembly',
  'memoryAddress',
  'memoryData',
  'unreadableBytes',
  'bytesWritten',
  'customBody',
  'state',
  'adapter',
  'timedOut',
  'output',
] as const;

/** 从 details 提取已知键子集（至少一个已知键才返回 payload，否则 null） */
function pickKnownKeys(details: Record<string, unknown>): Record<string, unknown> | null {
  const picked: Record<string, unknown> = {};
  for (const key of KNOWN_DETAIL_KEYS) {
    if (key in details) {
      picked[key] = details[key];
    }
  }
  return Object.keys(picked).length > 0 ? picked : null;
}

/** 从 result 提取 details 子对象（宽松：非对象返回 null） */
function extractDetails(result: unknown): Record<string, unknown> | null {
  if (typeof result !== 'object' || result === null) return null;
  const record = result as Record<string, unknown>;
  const details = record.details;
  if (typeof details === 'object' && details !== null) {
    return details as Record<string, unknown>;
  }
  // info details 未包裹时回退 result 本体（引擎部分形态直接挂已知键）
  return pickKnownKeys(record);
}

/** 从 result 提取纯文本兜底（content 块 text 拼接 / 字符串直出） */
function extractFallbackText(result: unknown): string {
  if (typeof result === 'string') return result;
  if (typeof result !== 'object' || result === null) return '';
  const record = result as Record<string, unknown>;
  if (typeof record.output === 'string') return record.output;
  const content = record.content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) =>
      typeof block === 'object' && block !== null && typeof (block as { text?: unknown }).text === 'string'
        ? (block as { text: string }).text
        : '',
    )
    .filter((part) => part !== '')
    .join('\n');
}

/**
 * 解析 debug 工具结果为结构化视图（宽松容错，永不抛错）。
 * @param action 本次调试 action（缺省按未知处理落 text 组）
 * @param result execute 返回值（含 details / content / isError 语义）
 */
export function parseDebugDetails(action: unknown, result: unknown): DebugStructuredView {
  const actionName = typeof action === 'string' && action !== '' ? action : 'unknown';
  const isError =
    typeof result === 'object' && result !== null && (result as { isError?: unknown }).isError === true;
  const details = extractDetails(result);
  const payload = details ? pickKnownKeys(details) : null;
  return {
    group: groupOfAction(actionName),
    action: actionName,
    ok: !isError,
    payload,
    fallbackText: payload ? '' : extractFallbackText(result),
  };
}
