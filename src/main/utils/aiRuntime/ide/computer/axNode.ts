// info AX 节点转换：原始节点规范化、ref 登记、文本树渲染与脚本错误映射

import { AxRefRegistry } from './axRefs';
import { DesktopError } from './errors';
import { parsePowerShellJson, type PowerShellRunner } from './powershell';
import type { DesktopAxNode, DesktopRect } from './types';

/** 文本树最大字符数 */
const MAX_TEXT_CHARS = 120_000;

/** 控件树运行依赖 */
export interface AxRuntime {
  runner: PowerShellRunner;
  refs: AxRefRegistry;
}

/** 原始控件节点 */
export interface RawAxNode {
  path: number[];
  runtimeId: number[];
  role: string;
  name: string;
  automationId: string;
  className: string;
  value: string | null;
  bounds: { x: number; y: number; width: number; height: number };
  enabled: boolean;
  offscreen: boolean;
  childCount: number;
  depth: number;
}

/** 脚本返回结构 */
export interface AxScriptResult {
  ok?: boolean;
  code?: string;
  message?: string;
  window?: { name?: string };
  nodes?: RawAxNode[];
  node?: RawAxNode;
  attributes?: Array<[string, string]>;
}

/** 读取有限整数 */
export function finiteInt(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : 0;
}

/** 截断取值范围 */
export function clamp(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const number = value === undefined ? fallback : Math.round(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, number));
}

/** 规范化角色名 */
export function normalizeRole(nativeRole: string): string {
  const short = nativeRole.replace(/^ControlType\./i, '').trim();
  return short === '' ? 'unknown' : short.toLowerCase();
}

/** 转换节点边界 */
function toBounds(raw: RawAxNode['bounds']): DesktopRect {
  return {
    x: finiteInt(raw?.x),
    y: finiteInt(raw?.y),
    width: Math.max(0, finiteInt(raw?.width)),
    height: Math.max(0, finiteInt(raw?.height)),
  };
}

/** 原始节点转桌面节点 */
export function toDesktopNode(
  raw: RawAxNode,
  windowId: string,
  ref: string,
): DesktopAxNode {
  const nativeRole =
    typeof raw.role === 'string' ? raw.role : 'ControlType.Unknown';
  return {
    ref,
    windowId,
    role: normalizeRole(nativeRole),
    nativeRole,
    name: typeof raw.name === 'string' ? raw.name : '',
    automationId: typeof raw.automationId === 'string' ? raw.automationId : '',
    className: typeof raw.className === 'string' ? raw.className : '',
    value: typeof raw.value === 'string' ? raw.value : null,
    bounds: toBounds(raw.bounds),
    enabled: raw.enabled !== false,
    offscreen: raw.offscreen === true,
    childCount: Math.max(0, finiteInt(raw.childCount)),
    depth: Math.max(0, finiteInt(raw.depth)),
  };
}

/** 登记并转换原始节点 */
export function registerNode(
  raw: RawAxNode,
  windowId: string,
  refs: AxRefRegistry,
): DesktopAxNode {
  const record = refs.register(windowId, {
    windowId,
    path: Array.isArray(raw.path) ? raw.path : [],
    runtimeId: Array.isArray(raw.runtimeId) ? raw.runtimeId : [],
    role: normalizeRole(String(raw.role ?? '')),
    name: typeof raw.name === 'string' ? raw.name : '',
  });
  return toDesktopNode(raw, windowId, record.ref);
}

/** 渲染可读控件树文本 */
export function renderAxTree(nodes: DesktopAxNode[]): {
  text: string;
  truncated: boolean;
} {
  const lines: string[] = [];
  let truncated = false;
  let length = 0;
  for (const node of nodes) {
    const parts = [
      `${'  '.repeat(node.depth)}@${node.ref} ${node.role}`,
      `"${node.name}"`,
      `@(${node.bounds.x},${node.bounds.y},${node.bounds.width},${node.bounds.height})`,
    ];
    if (node.automationId !== '') {
      parts.push(`#${node.automationId}`);
    }
    if (!node.enabled) {
      parts.push('不可用');
    }
    if (node.offscreen) {
      parts.push('离屏');
    }
    const line = parts.join(' ');
    lines.push(line);
    length += line.length + 1;
    if (length > MAX_TEXT_CHARS) {
      truncated = true;
      break;
    }
  }
  return { text: lines.join('\n'), truncated };
}

/** 执行 UIA 脚本并把脚本错误映射为桌面错误 */
export async function runAxScript(
  runtime: AxRuntime,
  script: string,
  timeoutMs: number,
): Promise<AxScriptResult> {
  const result = await runtime.runner.run(script, timeoutMs);
  const parsed = parsePowerShellJson<AxScriptResult>(result);
  if (parsed.ok === true) {
    return parsed;
  }
  if (parsed.code === 'AX_REF_EXPIRED') {
    throw new DesktopError(
      'AX_REF_EXPIRED',
      parsed.message ?? '元素引用已失效',
      '目标元素路径或运行时标识已变化，请重新执行 ax_snapshot 或 ax_query。',
    );
  }
  if (parsed.code === 'WINDOW_NOT_FOUND') {
    throw new DesktopError(
      'WINDOW_NOT_FOUND',
      parsed.message ?? '目标窗口不可访问',
      '请先执行 windows 获取最新窗口 id，并确认窗口未被关闭。',
    );
  }
  throw new DesktopError(
    'AX_UNAVAILABLE',
    parsed.message ?? 'UI Automation 读取失败',
    '请以与目标应用相同的权限级别运行，并解锁屏幕后重试。',
  );
}

/** 校验窗口 id 并转句柄 */
export function toHandle(windowId: string): number {
  const handle = Number(windowId);
  if (!Number.isFinite(handle) || handle <= 0) {
    throw new DesktopError(
      'WINDOW_NOT_FOUND',
      `窗口 id 非法：${windowId}`,
      '请先执行 windows 获取十进制窗口 id。',
    );
  }
  return Math.round(handle);
}
