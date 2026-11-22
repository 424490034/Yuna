// info macOS 控件树脚本层：执行 System Events JXA、解析节点并映射真实错误
// info 未授权或脚本失败时明确报错，不返回空树冒充可用

import type { RawAxNode } from '../axNode';
import { commandFailure, type CommandRunner } from '../commandRunner';
import { DesktopError } from '../errors';
import { MAC_AX_SNAPSHOT_JXA } from '../scripts/macos';

/** 读取目标进程与窗口标题 */
export interface MacAxTarget {
  /** 目标进程 */
  pid: number;
  /** 目标窗口标题，空字符串表示进程内全部窗口 */
  windowTitle: string;
}

/** 控件树读取参数 */
export interface MacAxReadOptions extends MacAxTarget {
  /** 最大深度 */
  maxDepth: number;
  /** 最大节点数 */
  maxNodes: number;
}

/** 控件树脚本结果 */
interface MacAxScriptResult {
  ok?: boolean;
  code?: string;
  message?: string;
  windowTitle?: string;
  nodes?: unknown;
  truncated?: boolean;
}

/** 辅助功能授权提示 */
const MAC_AX_HINT =
  '请在系统设置 → 隐私与安全性 → 辅助功能中授予本应用权限后重试；未授权时不会读取控件树。';

/** 有限整数 */
function finiteInt(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : 0;
}

/** 规范化原始节点 */
export function parseMacAxNodes(raw: unknown): RawAxNode[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const nodes: RawAxNode[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const bounds =
      typeof record.bounds === 'object' && record.bounds !== null
        ? (record.bounds as Record<string, unknown>)
        : {};
    nodes.push({
      path: Array.isArray(record.path) ? record.path.map(finiteInt) : [],
      runtimeId: Array.isArray(record.runtimeId) ? record.runtimeId.map(finiteInt) : [],
      role: String(record.role ?? 'AXUnknown'),
      name: String(record.name ?? ''),
      automationId: String(record.automationId ?? ''),
      className: String(record.className ?? ''),
      value: typeof record.value === 'string' ? record.value : null,
      bounds: {
        x: finiteInt(bounds.x),
        y: finiteInt(bounds.y),
        width: Math.max(0, finiteInt(bounds.width)),
        height: Math.max(0, finiteInt(bounds.height)),
      },
      enabled: record.enabled !== false,
      offscreen: record.offscreen === true,
      childCount: Math.max(0, finiteInt(record.childCount)),
      depth: Math.max(0, finiteInt(record.depth)),
    });
  }
  return nodes;
}

/** 执行控件树脚本并解析结果 */
export async function readMacAx(
  runner: CommandRunner,
  options: MacAxReadOptions,
): Promise<{ windowTitle: string; nodes: RawAxNode[]; truncated: boolean }> {
  const result = await runner.run('osascript', [
    '-l',
    'JavaScript',
    '-e',
    MAC_AX_SNAPSHOT_JXA,
    String(options.pid),
    options.windowTitle,
    String(options.maxDepth),
    String(options.maxNodes),
  ]);
  if (result.spawnError) {
    throw new DesktopError(
      'AX_UNAVAILABLE',
      `无法执行 osascript（${result.spawnError}）`,
      MAC_AX_HINT,
    );
  }
  if (result.exitCode !== 0) {
    throw commandFailure(result, 'macOS 控件树读取失败', MAC_AX_HINT);
  }
  let parsed: MacAxScriptResult;
  try {
    parsed = JSON.parse(result.stdout.trim()) as MacAxScriptResult;
  } catch {
    throw new DesktopError(
      'PROBE_FAILED',
      'macOS 控件树输出不是有效 JSON',
      '请确认 osascript 与 System Events 可用后重试。',
    );
  }
  if (parsed.ok !== true) {
    if (parsed.code === 'WINDOW_NOT_FOUND') {
      throw new DesktopError(
        'WINDOW_NOT_FOUND',
        parsed.message ?? '目标窗口不可访问',
        '请先执行 windows 获取最新窗口 id，并确认窗口未被关闭。',
      );
    }
    throw new DesktopError(
      'AX_UNAVAILABLE',
      parsed.message ?? 'System Events 控件树读取失败',
      MAC_AX_HINT,
    );
  }
  return {
    windowTitle: String(parsed.windowTitle ?? options.windowTitle),
    nodes: parseMacAxNodes(parsed.nodes),
    truncated: parsed.truncated === true,
  };
}
