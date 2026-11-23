// info 可访问性树预算序列化：按深度/节点/字符预算收敛为有界文本，
// info 通过 CDP 主帧与深度参数限制抓取范围，避免整页 AX 树一次性遍历阻塞读取预算

/** AX 节点（CDP Accessibility.getFullAXTree 形状子集） */
export interface BrowserAxNode {
  /** 节点 id */
  nodeId?: string;
  /** 角色（role.value 为可读角色名） */
  role?: { value?: string };
  /** 名称 */
  name?: { value?: string };
  /** 当前值 */
  value?: { value?: string };
  /** 子节点 id 列表 */
  childIds?: string[];
  /** 是否被辅助技术忽略 */
  ignored?: boolean;
}

/** AX 序列化预算 */
export interface BrowserAxSnapshotBudget {
  /** 输出字符上限 */
  maxChars: number;
  /** 递归深度上限（同时作为 CDP depth 参数） */
  maxDepth: number;
  /** 访问节点上限 */
  maxNodes: number;
}

/** 预算入参（缺省字段取默认值） */
export interface BrowserAxBudgetInput {
  /** 输出字符上限 */
  maxChars?: number;
  /** 递归深度上限 */
  maxDepth?: number;
  /** 访问节点上限 */
  maxNodes?: number;
}

/** 序列化截断原因 */
export type BrowserAxTruncatedReason = 'chars' | 'depth' | 'nodes';

/** AX 序列化结果 */
export interface BrowserAxSerializeResult {
  /** 渲染后的缩进文本 */
  tree: string;
  /** 实际访问的节点数 */
  nodeCount: number;
  /** 是否发生截断 */
  truncated: boolean;
  /** 截断原因（去重后按首次命中顺序） */
  truncatedReasons: BrowserAxTruncatedReason[];
  /** 实际到达的最大缩进深度 */
  maxDepthReached: number;
}

/** 默认输出字符上限 */
export const BROWSER_AX_DEFAULT_MAX_CHARS = 8_000;

/** 默认递归深度上限 */
export const BROWSER_AX_DEFAULT_MAX_DEPTH = 48;

/** 默认访问节点上限 */
export const BROWSER_AX_DEFAULT_MAX_NODES = 1_200;

/** 单行标签字符上限（角色/名称/值分别裁剪） */
export const BROWSER_AX_MAX_LABEL_CHARS = 200;

/** 把数值收敛到合法整数范围 */
function clampInt(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * 归一化 AX 序列化预算
 * @param input 部分预算字段
 */
export function resolveBrowserAxBudget(
  input: BrowserAxBudgetInput = {},
): BrowserAxSnapshotBudget {
  return {
    maxChars: clampInt(input.maxChars, 1, 200_000, BROWSER_AX_DEFAULT_MAX_CHARS),
    maxDepth: clampInt(input.maxDepth, 1, 256, BROWSER_AX_DEFAULT_MAX_DEPTH),
    maxNodes: clampInt(input.maxNodes, 1, 20_000, BROWSER_AX_DEFAULT_MAX_NODES),
  };
}

/** 裁剪单行标签，避免超长名称独占预算 */
function clampLabel(text: string): string {
  return text.length <= BROWSER_AX_MAX_LABEL_CHARS
    ? text
    : `${text.slice(0, BROWSER_AX_MAX_LABEL_CHARS)}…`;
}

/** 读取节点角色名 */
function readNodeRole(node: BrowserAxNode): string {
  return typeof node.role?.value === 'string' ? node.role.value : '';
}

/** 判断角色是否需要渲染为一行（none/presentation 只透传子节点） */
function isRenderableRole(role: string): boolean {
  return role !== '' && role !== 'none' && role !== 'presentation';
}

/**
 * 按预算把 AX 节点数组序列化为缩进文本
 * @param nodes CDP 返回的节点数组（通常已按 depth 限制）
 * @param budgetInput 字符/深度/节点预算
 */
export function serializeBrowserAxTree(
  nodes: readonly BrowserAxNode[],
  budgetInput: BrowserAxBudgetInput = {},
): BrowserAxSerializeResult {
  const budget = resolveBrowserAxBudget(budgetInput);
  const byId = new Map<string, BrowserAxNode>();
  const reasons: BrowserAxTruncatedReason[] = [];
  let truncated = false;

  /** 记录截断原因（去重） */
  const markTruncated = (reason: BrowserAxTruncatedReason): void => {
    truncated = true;
    if (!reasons.includes(reason)) {
      reasons.push(reason);
    }
  };

  // info 先按节点预算截取输入，避免超大数组构建映射时占用过多内存
  for (const node of nodes) {
    if (!node || !node.nodeId) {
      continue;
    }
    if (byId.size >= budget.maxNodes) {
      markTruncated('nodes');
      break;
    }
    byId.set(node.nodeId, node);
  }

  const childSet = new Set<string>();
  for (const node of byId.values()) {
    for (const childId of node.childIds ?? []) {
      childSet.add(childId);
    }
  }
  const roots = [...byId.values()].filter(
    (node) => node.nodeId !== undefined && !childSet.has(node.nodeId),
  );

  const lines: string[] = [];
  let usedChars = 0;
  let visited = 0;
  let maxDepthReached = 0;
  // info 预留截断标记空间，保证追加标记后仍不超过字符上限
  const markerReserve = Math.min(96, Math.max(12, Math.floor(budget.maxChars / 4)));
  const lineBudget = Math.max(1, budget.maxChars - markerReserve);

  /** 追加一行；超出字符预算时返回 false 并停止遍历 */
  const pushLine = (line: string): boolean => {
    const separator = lines.length > 0 ? 1 : 0;
    if (usedChars + line.length + separator > lineBudget) {
      markTruncated('chars');
      return false;
    }
    lines.push(line);
    usedChars += line.length + separator;
    return true;
  };

  /** 递归访问节点；返回 false 表示整棵树停止遍历 */
  const visit = (node: BrowserAxNode | undefined, depth: number, guard: number): boolean => {
    if (!node) {
      return true;
    }
    // info 忽略节点和透传节点不增加缩进，额外 guard 防止链式透传绕过深度限制
    if (guard > budget.maxDepth * 2 + 16) {
      markTruncated('depth');
      return false;
    }
    if (visited >= budget.maxNodes) {
      markTruncated('nodes');
      return false;
    }
    visited += 1;
    if (depth > maxDepthReached) {
      maxDepthReached = depth;
    }
    const childIds = node.childIds ?? [];
    if (node.ignored) {
      if (childIds.length > 0 && depth >= budget.maxDepth) {
        markTruncated('depth');
        return true;
      }
      for (const childId of childIds) {
        if (!visit(byId.get(childId), depth, guard + 1)) {
          return false;
        }
      }
      return true;
    }
    const role = readNodeRole(node);
    if (!isRenderableRole(role)) {
      if (childIds.length > 0 && depth >= budget.maxDepth) {
        markTruncated('depth');
        return true;
      }
      for (const childId of childIds) {
        if (!visit(byId.get(childId), depth, guard + 1)) {
          return false;
        }
      }
      return true;
    }
    const nameText = typeof node.name?.value === 'string' ? node.name.value : '';
    const valueText = typeof node.value?.value === 'string' ? node.value.value : '';
    const name = nameText ? ` "${clampLabel(nameText)}"` : '';
    const value = valueText ? ` =${JSON.stringify(clampLabel(valueText))}` : '';
    const line = `${'  '.repeat(depth)}- ${clampLabel(role)}${name}${value}`;
    if (!pushLine(line)) {
      return false;
    }
    if (childIds.length === 0) {
      return true;
    }
    if (depth >= budget.maxDepth) {
      markTruncated('depth');
      return true;
    }
    for (const childId of childIds) {
      if (!visit(byId.get(childId), depth + 1, guard + 1)) {
        return false;
      }
    }
    return true;
  };

  for (const root of roots) {
    if (!visit(root, 0, 0)) {
      break;
    }
  }

  let tree = lines.join('\n');
  if (!tree) {
    tree = '(empty accessibility tree)';
  }
  if (truncated) {
    tree += `\n... [truncated: ${reasons.join('+')}; ${visited} nodes, depth ${maxDepthReached}]`;
  }
  // info 最终再按字符上限硬裁，保证任何标记追加后输出仍然有界
  if (tree.length > budget.maxChars) {
    tree = tree.slice(0, budget.maxChars);
  }
  return {
    tree,
    nodeCount: visited,
    truncated,
    truncatedReasons: reasons,
    maxDepthReached,
  };
}
