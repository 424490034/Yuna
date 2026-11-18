// info 电脑操作与能力工具主进程侧策略：动作分档、能力调用超时与错误转译
// info 主进程审批门与 worker 能力层共用动作分档，保证两侧结论一致
// info 未知方法、非法链一律按执行类处理（宁可多问一次，不可漏审）
// info 审批分档只认固定观察动作白名单；模型自述的 read_only 不参与分档

import { IdeToolRpcError } from './clientTypes';

/** 动作分档：read 观察类 / exec 输入与变更类 */
export type ComputerActionTier = 'read' | 'exec';

/**
 * 固定只读动作白名单（观察类）
 * - 仅能力探测为固定观察动作；模型无法通过入参扩充该名单
 * - 桌面脚本 run 不在白名单内：脚本可含任意写操作
 */
export const COMPUTER_READONLY_ACTION_NAMES: readonly string[] = ['capabilities', 'close'];

/** 能力动作缺省超时预算（秒）：与上游桌面动作默认预算一致 */
export const CAPABILITY_ACTION_DEFAULT_TIMEOUT_SEC = 120;

/** 能力动作超时预算上限（秒）：与上游浏览器 / 桌面动作预算上限一致 */
export const CAPABILITY_ACTION_MAX_TIMEOUT_SEC = 300;

/** 能力调用 RPC 超时余量（毫秒）：主进程收口晚于上游动作预算，防合法长动作被判超时 */
export const CAPABILITY_RPC_TIMEOUT_MARGIN_MS = 10_000;

/** 桌面根方法分档（枚举 / display 解析 / 截屏与 zoom / 无障碍读取 / 剪贴板读为观察类） */
const DESKTOP_METHOD_TIERS: Record<string, ComputerActionTier> = {
  capabilities: 'read',
  displays: 'read',
  display: 'read',
  'apps.list': 'read',
  windows: 'read',
  window: 'read',
  focusedWindow: 'read',
  screenshot: 'read',
  zoom: 'read',
  elementAt: 'read',
  focusedElement: 'read',
  ref: 'read',
  'clipboard.read': 'read',
  'control.state': 'read',
  'apps.open': 'exec',
  'control.acquire': 'exec',
  'control.release': 'exec',
  holdKeys: 'exec',
  holdMouse: 'exec',
  click: 'exec',
  doubleClick: 'exec',
  move: 'exec',
  drag: 'exec',
  scroll: 'exec',
  type: 'exec',
  press: 'exec',
  'clipboard.write': 'exec',
};

/** 显示器句柄方法分档（仅截取与输入，无窗口级无障碍与激活） */
const DISPLAY_METHOD_TIERS: Record<string, ComputerActionTier> = {
  screenshot: 'read',
  zoom: 'read',
  click: 'exec',
  doubleClick: 'exec',
  move: 'exec',
  drag: 'exec',
  scroll: 'exec',
  type: 'exec',
  press: 'exec',
  holdKeys: 'exec',
  holdMouse: 'exec',
};

/** 窗口句柄方法分档 */
const WINDOW_METHOD_TIERS: Record<string, ComputerActionTier> = {
  observe: 'read',
  screenshot: 'read',
  zoom: 'read',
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
  'menu.items': 'exec',
  'menu.select': 'exec',
  bringToCurrentSpace: 'exec',
  holdKeys: 'exec',
  holdMouse: 'exec',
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
  doubleClick: 'exec',
  type: 'exec',
  selectText: 'exec',
  focus: 'exec',
};

/** 可承接一次句柄跳转的根方法（跳转到对应句柄的方法表） */
const HANDLE_ROOTS: Record<string, Record<string, ComputerActionTier>> = {
  window: WINDOW_METHOD_TIERS,
  display: DISPLAY_METHOD_TIERS,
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
 * - 两步链：按句柄方法分档判定（句柄跳转仅允许 window / display / ref）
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
 * - capabilities：命中固定只读动作白名单，观察类
 * - call：按方法链判定（只读方法链放行，非法链按执行类）
 * - run：一律执行类（桌面脚本可含任意写操作，模型自述 read_only 不构成豁免）
 * - 其余动作（close 等）与非法入参：执行类
 */
export function isReadOnlyComputerAction(params: unknown): boolean {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return false;
  }
  const obj = params as { action?: unknown; chain?: unknown };
  if (typeof obj.action === 'string' && COMPUTER_READONLY_ACTION_NAMES.includes(obj.action)) {
    return true;
  }
  if (obj.action === 'call') {
    return isReadOnlyComputerChain(obj.chain);
  }
  // info run 携带 read_only:true：控制器按只读快照阻断桌面输入与变更，按只读档免审
  if (obj.action === 'run') {
    return isReadOnlyComputerRunRequest(params);
  }
  return false;
}

/**
 * 判定桌面脚本入参是否声明只读（入参事实判定）
 * - 只陈述模型入参里 read_only 字段的事实，供上游执行约束与审批分档使用
 * - 桌面控制器按该标记进入只读快照（阻断输入与变更），故可作为免审依据
 */
export function isReadOnlyComputerRunRequest(params: unknown): boolean {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return false;
  }
  const obj = params as { action?: unknown; read_only?: unknown };
  return obj.action === 'run' && obj.read_only === true;
}

/** 读取能力入参里的动作超时秒数（非法或缺省值回落到缺省预算） */
function readCapabilityTimeoutSec(params: unknown): number {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return CAPABILITY_ACTION_DEFAULT_TIMEOUT_SEC;
  }
  const raw = (params as { timeout?: unknown }).timeout;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return CAPABILITY_ACTION_DEFAULT_TIMEOUT_SEC;
  }
  return Math.min(raw, CAPABILITY_ACTION_MAX_TIMEOUT_SEC);
}

/**
 * 解析能力调用的 RPC 超时（毫秒）
 * - 按模型入参 timeout（秒）换算，缺省 120s、上限 300s
 * - 额外加 10s 余量：主进程收口晚于上游动作预算，防长动作被主进程提前判超时
 */
export function resolveCapabilityRpcTimeoutMs(params: unknown): number {
  return readCapabilityTimeoutSec(params) * 1000 + CAPABILITY_RPC_TIMEOUT_MARGIN_MS;
}

/** 能力工具失败结果载荷（与 worker 成功载荷同形；isError=true 由结果转译层补 error: 前缀） */
export interface CapabilityToolErrorPayload {
  isError: true;
  content: Array<{ type: 'text'; text: string }>;
}

/**
 * 能力工具错误转译：仅工具级失败（TOOL_ERROR）转译为可读结果载荷
 * - 其余错误码（TIMEOUT / CRASHED / CANCELLED 等）返回 null，由调用方保持上抛语义
 */
export function toCapabilityToolErrorPayload(error: unknown): CapabilityToolErrorPayload | null {
  if (error instanceof IdeToolRpcError && error.code === 'TOOL_ERROR') {
    return { isError: true, content: [{ type: 'text', text: error.message }] };
  }
  return null;
}
