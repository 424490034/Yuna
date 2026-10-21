// info 电脑操作动作分档策略：只读动作放行、执行动作需审批
// info 主进程审批门与 worker 能力层共用本文件，保证两侧分档结论一致
// info 未知方法、非法链一律按执行类处理（宁可多问一次，不可漏审）

/** 动作分档：read 观察类 / exec 输入与变更类 */
export type ComputerActionTier = 'read' | 'exec';

/** 桌面根方法分档（截屏 / 枚举 / 无障碍读取 / 剪贴板读为观察类） */
const DESKTOP_METHOD_TIERS: Record<string, ComputerActionTier> = {
  capabilities: 'read',
  displays: 'read',
  windows: 'read',
  window: 'read',
  focusedWindow: 'read',
  screenshot: 'read',
  elementAt: 'read',
  focusedElement: 'read',
  ref: 'read',
  'clipboard.read': 'read',
  click: 'exec',
  doubleClick: 'exec',
  move: 'exec',
  drag: 'exec',
  scroll: 'exec',
  type: 'exec',
  press: 'exec',
  'clipboard.write': 'exec',
};

/** 窗口句柄方法分档 */
const WINDOW_METHOD_TIERS: Record<string, ComputerActionTier> = {
  screenshot: 'read',
  ax: 'read',
  find: 'read',
  ref: 'read',
  click: 'exec',
  doubleClick: 'exec',
  move: 'exec',
  drag: 'exec',
  scroll: 'exec',
  type: 'exec',
  press: 'exec',
  raise: 'exec',
};

/** 元素句柄方法分档 */
const ELEMENT_METHOD_TIERS: Record<string, ComputerActionTier> = {
  value: 'read',
  bounds: 'read',
  attributes: 'read',
  actions: 'read',
  parent: 'read',
  children: 'read',
  setValue: 'exec',
  perform: 'exec',
  press: 'exec',
  click: 'exec',
  focus: 'exec',
};

/** 可承接一次句柄跳转的根方法（跳转到对应句柄的方法表） */
const HANDLE_ROOTS: Record<string, Record<string, ComputerActionTier>> = {
  window: WINDOW_METHOD_TIERS,
  ref: ELEMENT_METHOD_TIERS,
};

/** 读取方法链单步的方法名（非对象或非法字段返回空串） */
function readChainMethod(step: unknown): string {
  if (!step || typeof step !== 'object' || Array.isArray(step)) {
    return '';
  }
  const method = (step as { method?: unknown }).method;
  return typeof method === 'string' ? method : '';
}

/**
 * 判定方法链是否只读
 * - 单步链：按桌面根方法分档判定
 * - 两步链：按句柄方法分档判定（句柄跳转仅允许 window / ref）
 * - 链长越界、未知方法、非法跳转一律按执行类处理
 */
export function isReadOnlyComputerChain(chain: unknown): boolean {
  if (!Array.isArray(chain) || chain.length === 0 || chain.length > 2) {
    return false;
  }
  const rootMethod = readChainMethod(chain[0]);
  if (!rootMethod || !Object.hasOwn(DESKTOP_METHOD_TIERS, rootMethod)) {
    return false;
  }
  if (chain.length === 1) {
    return DESKTOP_METHOD_TIERS[rootMethod] === 'read';
  }
  const handleTiers = HANDLE_ROOTS[rootMethod];
  if (!handleTiers) {
    return false;
  }
  const handleMethod = readChainMethod(chain[1]);
  if (!handleMethod || !Object.hasOwn(handleTiers, handleMethod)) {
    return false;
  }
  return handleTiers[handleMethod] === 'read';
}

/**
 * 判定电脑操作调用是否只读（决定审批分档）
 * - capabilities：能力探测，观察类
 * - call：按方法链判定
 * - run：显式 read_only 为真时视为观察类
 * - 其余动作（close 等）与非法入参：执行类
 */
export function isReadOnlyComputerAction(params: unknown): boolean {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return false;
  }
  const obj = params as { action?: unknown; chain?: unknown; read_only?: unknown };
  if (obj.action === 'capabilities') {
    return true;
  }
  if (obj.action === 'call') {
    return isReadOnlyComputerChain(obj.chain);
  }
  if (obj.action === 'run') {
    return obj.read_only === true;
  }
  return false;
}
