/**
 * cuaFlowToolCore — cua_flow 的参数收窄与调用卡片纯逻辑。
 *
 * 只允许固定字段透传给内嵌程序，避免模型参数把文件路径等无关输入带进
 * cua_run_code 的持久程序环境。
 */

/** cua_flow 支持的批量操作 */
export const CUA_FLOW_OPERATIONS = ['observe', 'apply', 'wait', 'status'] as const;

/** cua_flow 操作类型 */
export type CuaFlowOperation = (typeof CUA_FLOW_OPERATIONS)[number];

/** 允许透传给内嵌程序的参数键 */
const FLOW_ARGUMENT_KEYS = [
  'op',
  'app',
  'windowId',
  'fields',
  'path',
  'checks',
  'choices',
  'keys',
  'submit',
  'until',
  'waitFor',
  'query',
  'interactiveOnly',
  'diff',
  'maxChars',
  'frame',
  'reuseMs',
  'timeoutMs',
] as const;

/** 调用卡片展示所需的参数子集 */
interface FlowCallShape {
  /** 操作类型 */
  op?: unknown;
  /** 字段对数量（用于摘要） */
  fields?: unknown;
}

/**
 * 判断值是否为普通对象
 *
 * @param value 待判定值
 * @returns 是否为非数组对象
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 校验并收窄 cua_flow 参数
 *
 * @param args 模型传入的原始参数
 * @returns 是否合法及收窄后的参数
 */
export function narrowFlowArguments(
  args: unknown,
): { ok: true; value: Record<string, unknown> } | { ok: false; summary: string } {
  if (!isRecord(args)) {
    return { ok: false, summary: '参数无效：需要包含 op 的对象。' };
  }
  const op = args.op;
  if (typeof op !== 'string' || !(CUA_FLOW_OPERATIONS as readonly string[]).includes(op)) {
    return {
      ok: false,
      summary: '未知 op；可选 observe / apply / wait / status。',
    };
  }
  const picked: Record<string, unknown> = {};
  for (const key of FLOW_ARGUMENT_KEYS) {
    if (args[key] !== undefined) {
      picked[key] = args[key];
    }
  }
  return { ok: true, value: picked };
}

/**
 * 投影 cua_flow 的调用卡片标题与图标分类
 *
 * @param args 模型传入的原始参数
 * @returns 调用卡片展示信息
 */
export function presentCuaFlowCall(args: unknown): {
  card: 'generic';
  title: string;
  kind: 'read' | 'edit' | 'execute' | 'other';
} {
  const shape: FlowCallShape = isRecord(args) ? args : {};
  if (shape.op === 'observe') return { card: 'generic', title: '查看窗口', kind: 'read' };
  if (shape.op === 'status') return { card: 'generic', title: '查看桌面能力', kind: 'read' };
  if (shape.op === 'wait') return { card: 'generic', title: '等待界面变化', kind: 'read' };
  if (shape.op === 'apply') {
    const count = Array.isArray(shape.fields) ? shape.fields.length : 0;
    return { card: 'generic', title: `批量界面操作${count > 0 ? `（${count} 个字段）` : ''}`, kind: 'edit' };
  }
  return { card: 'generic', title: '电脑操作', kind: 'other' };
}
