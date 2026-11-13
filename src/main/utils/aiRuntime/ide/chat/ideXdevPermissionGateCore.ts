// info 设备执行权限门：动态派发路径（绕过外层 write 门）的用户审批包装
// info 复用 xdevApproved 打标短路，避免与外层 deviceWriteTier 门双重弹窗
import type { XdevToolInstance } from './ideXdevCore';

// info 需用户审批的工具白名单（破坏性设备）
export const PERMISSION_REQUIRED_TOOLS: Record<string, true> = {
  bash: true,
  edit: true,
  delete: true,
  move: true,
};

// info 审批选项 id（fail-closed：未知 id 视为拒绝）
export type XdevPermissionOptionId = 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';

// info 合法选项集合
const PERMISSION_OPTION_IDS = new Set<XdevPermissionOptionId>([
  'allow_once',
  'allow_always',
  'reject_once',
  'reject_always',
]);

// info 权限意图（审批卡展示 + 持久决策键）
export interface XdevPermissionIntent {
  // info 工具名
  toolName: string;
  // info 审批标题
  title: string;
  // info 涉及路径（编辑器定位）
  paths?: string[];
  // info 持久决策缓存键
  cacheKey: string;
}

// info 审批请求（宿主弹卡）
export interface XdevPermissionRequest {
  // info 工具名
  toolName: string;
  // info 标题
  title: string;
  // info 涉及路径
  paths?: string[];
  // info 原始参数
  args: Record<string, unknown>;
  // info 中止信号
  signal?: AbortSignal;
}

// info 权限门依赖（审批链 + 持久决策存取）
export interface XdevPermissionGateDeps {
  // info 请求用户审批（undefined = 取消）
  requestApproval(request: XdevPermissionRequest): Promise<XdevPermissionOptionId | undefined>;
  // info 读取持久决策
  getPersistedDecision(cacheKey: string): 'allow_always' | 'reject_always' | undefined;
  // info 写入持久决策
  setPersistedDecision(cacheKey: string, decision: 'allow_always' | 'reject_always'): void;
}

// info 安全取字符串属性
function stringProp(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

// info 从 edit 参数提取破坏性意图（delete/move）；非破坏性返回 undefined
function getEditDestructiveIntent(args: unknown): { kind: 'delete' | 'move'; paths: string[] } | undefined {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return undefined;
  }
  const edits = (args as { edits?: unknown }).edits;
  if (!Array.isArray(edits)) {
    return undefined;
  }
  for (const entry of edits) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const op = stringProp(record, 'op') ?? stringProp(record, 'type');
    if (op === 'delete') {
      const target = stringProp(record, 'path') ?? stringProp(record, 'file');
      return { kind: 'delete', paths: target ? [target] : [] };
    }
    if (op === 'move') {
      const from = stringProp(record, 'from') ?? stringProp(record, 'path') ?? stringProp(record, 'oldPath');
      const to = stringProp(record, 'to') ?? stringProp(record, 'newPath') ?? stringProp(record, 'destination');
      return { kind: 'move', paths: [from, to].filter((value): value is string => typeof value === 'string') };
    }
  }
  return undefined;
}

// info 描述破坏性调用的权限意图；非破坏性返回 undefined
export function getPermissionIntent(toolName: string, args: unknown): XdevPermissionIntent | undefined {
  const input = args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  if (toolName === 'bash') {
    const command = stringProp(input, 'command')?.slice(0, 80);
    return { toolName, title: command || toolName, cacheKey: toolName };
  }
  if (toolName === 'delete') {
    const filePath = stringProp(input, 'path');
    return {
      toolName,
      title: filePath ? `Delete ${filePath}` : toolName,
      ...(filePath ? { paths: [filePath] } : {}),
      cacheKey: toolName,
    };
  }
  if (toolName === 'move') {
    const from = stringProp(input, 'oldPath') ?? stringProp(input, 'path') ?? stringProp(input, 'from');
    const to = stringProp(input, 'newPath') ?? stringProp(input, 'to') ?? stringProp(input, 'destination');
    if (from && to) {
      return { toolName, title: `Move ${from} to ${to}`, paths: [from, to], cacheKey: toolName };
    }
    return {
      toolName,
      title: from ? `Move ${from}` : toolName,
      ...(from ? { paths: [from] } : {}),
      cacheKey: toolName,
    };
  }
  if (toolName === 'edit') {
    const intent = getEditDestructiveIntent(args);
    if (!intent) {
      return undefined;
    }
    if (intent.kind === 'delete') {
      return {
        toolName,
        title: `Delete ${intent.paths[0] ?? 'edit target'}`,
        paths: intent.paths,
        cacheKey: 'edit:delete',
      };
    }
    const from = intent.paths[0];
    const to = intent.paths[1];
    return {
      toolName,
      title: from && to ? `Move ${from} to ${to}` : `Move ${from ?? to ?? 'edit target'}`,
      paths: intent.paths,
      cacheKey: 'edit:move',
    };
  }
  return undefined;
}

// info 深拷贝参数快照（批准时刻固化；内层原地改写不影响已授权内容）
function cloneArgs(args: Record<string, unknown>): Record<string, unknown> {
  try {
    return structuredClone(args);
  } catch {
    try {
      return JSON.parse(JSON.stringify(args)) as Record<string, unknown>;
    } catch {
      return { ...args };
    }
  }
}

// info 归一审批选项（未知 id fail-closed 返回 undefined）
function normalizeOption(decision: string | undefined): XdevPermissionOptionId | undefined {
  return decision && PERMISSION_OPTION_IDS.has(decision as XdevPermissionOptionId)
    ? (decision as XdevPermissionOptionId)
    : undefined;
}

/**
 * 创建设备执行权限门装饰器。
 * 仅包装白名单工具；外层审批键与本工具规范名一致时短路，持久决策短路；
 * 未知审批选项按拒绝结算（fail-closed）。
 * @param deps 审批链与持久决策依赖
 * @returns 设备实例装饰器
 */
export function createXdevPermissionGate(
  deps: XdevPermissionGateDeps,
): (tool: XdevToolInstance) => XdevToolInstance {
  return (tool) => {
    if (PERMISSION_REQUIRED_TOOLS[tool.name] !== true) {
      return tool;
    }
    return {
      ...tool,
      execute: async (args, opts) => {
        // info 外层 write 门已按本工具规范名批准（xdevApproved + 键匹配）：短路免二次弹窗
        const context = (opts as { context?: { xdevApproved?: boolean; xdevPolicyKey?: string } } | undefined)
          ?.context;
        if (context?.xdevApproved === true && context.xdevPolicyKey === tool.name) {
          // info 外层已批准：以批准时刻的参数快照执行
          return tool.execute(cloneArgs(args), opts);
        }
        const intent = getPermissionIntent(tool.name, args);
        if (!intent) {
          return tool.execute(args, opts);
        }
        // info 持久决策短路（已授权：固化参数快照）
        const persisted = deps.getPersistedDecision(intent.cacheKey);
        if (persisted === 'allow_always') {
          return tool.execute(cloneArgs(args), opts);
        }
        if (persisted === 'reject_always') {
          throw new Error('Tool call rejected by user (preference)');
        }
        if (opts?.signal?.aborted) {
          throw new Error('Permission request cancelled');
        }
        const decision = normalizeOption(
          await deps.requestApproval({
            toolName: tool.name,
            title: intent.title,
            ...(intent.paths ? { paths: intent.paths } : {}),
            args,
            ...(opts?.signal ? { signal: opts.signal } : {}),
          }),
        );
        if (decision === 'allow_always') {
          deps.setPersistedDecision(intent.cacheKey, 'allow_always');
        } else if (decision === 'reject_always') {
          deps.setPersistedDecision(intent.cacheKey, 'reject_always');
        }
        if (decision === undefined || decision === 'reject_once' || decision === 'reject_always') {
          throw new Error(`Tool call rejected by user (${tool.name})`);
        }
        // info 批准放行：以批准时刻的参数快照执行（内层原地改写不回写授权内容）
        return tool.execute(cloneArgs(args), opts);
      },
    };
  };
}
