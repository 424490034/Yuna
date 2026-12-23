/** asyncJobTree — 后台任务按父代理嵌套的任务树构建（面板展示顺序）。 */

import type { AsyncJobSnapshot } from '../types/asyncJobTypes';

/** 任务树行 */
export interface AsyncJobTreeRow {
  /** 稳定键（任务 id 或占位父代理键） */
  key: string;
  /** 任务快照；父代理已结束的占位行缺省 */
  job?: AsyncJobSnapshot;
  /** 代理 id（任务树归属键） */
  agentId?: string;
  /** 是否为父代理已结束的暗占位行 */
  placeholder: boolean;
  /** 是否有后代行（父结束后保留占位） */
  hasChildren: boolean;
  /** 层级（顶层 0） */
  depth: number;
  /** 各级竖向导轨是否延续 */
  rails: readonly boolean[];
  /** 是否为同级最后一行 */
  last: boolean;
}

/** 树节点（任务叶子或子代理聚合节点） */
interface TreeNode {
  key: string;
  job?: AsyncJobSnapshot;
  agentId?: string;
  placeholder: boolean;
  running: boolean;
  startTime: number;
  children: TreeNode[];
}

/** 是否为子代理任务（任务树代理头，带归属代理 id） */
function isTaskHead(job: AsyncJobSnapshot): job is AsyncJobSnapshot & { agentId: string } {
  return job.type === 'task' && Boolean(job.agentId);
}

/** 运行中优先、开始时间倒序、稳定键兜底 */
function compareNodes(left: TreeNode, right: TreeNode): number {
  return (
    Number(right.running) - Number(left.running) ||
    right.startTime - left.startTime ||
    (left.key < right.key ? -1 : left.key > right.key ? 1 : 0)
  );
}

/** 创建叶子节点 */
function leafNode(job: AsyncJobSnapshot): TreeNode {
  return {
    key: job.id,
    job,
    ...(job.agentId ? { agentId: job.agentId } : {}),
    placeholder: false,
    running: job.status === 'running',
    startTime: job.startTime,
    children: [],
  };
}

/**
 * 构建任务树行（任务按父代理嵌套，父代理已结束后保留暗占位）。
 * @param jobs 任务快照列表
 * @returns 面板顺序的树行
 */
export function buildAsyncJobTree(jobs: readonly AsyncJobSnapshot[]): AsyncJobTreeRow[] {
  /** 子代理聚合节点表 */
  const agentNodes = new Map<string, TreeNode>();
  /** 任务头快照 id（避免代理头重复挂载） */
  const headIds = new Set<string>();
  /** 顶层叶子（无代理归属） */
  const rootLeaves: TreeNode[] = [];

  /** 取（或创建）子代理聚合节点 */
  const ensureAgent = (agentId: string): TreeNode => {
    let node = agentNodes.get(agentId);
    if (!node) {
      node = {
        key: `agent:${agentId}`,
        agentId,
        placeholder: true,
        running: false,
        startTime: Number.POSITIVE_INFINITY,
        children: [],
      };
      agentNodes.set(agentId, node);
    }
    return node;
  };

  // info 第一遍：登记子代理任务头（同一代理多个任务时运行中优先，其次较新）
  for (const job of jobs) {
    if (!isTaskHead(job)) {
      continue;
    }
    const node = ensureAgent(job.agentId);
    if (
      !node.job ||
      (node.job.status !== 'running' &&
        (job.status === 'running' || job.startTime > node.job.startTime))
    ) {
      node.job = job;
    }
  }
  for (const node of agentNodes.values()) {
    if (node.job) {
      headIds.add(node.job.id);
      // info 代理头行以任务 id 为稳定键；占位父代理保留 agent: 键
      node.key = node.job.id;
      node.placeholder = false;
      node.running = node.job.status === 'running';
      node.startTime = node.job.startTime;
    }
  }

  // info 第二遍：挂载叶子（子代理内任务挂到代理节点，其余作为顶层）
  for (const job of jobs) {
    if (headIds.has(job.id)) {
      continue;
    }
    const leaf = leafNode(job);
    if (job.agentId) {
      ensureAgent(job.agentId).children.push(leaf);
    } else {
      rootLeaves.push(leaf);
    }
  }

  /** 代理父子关系（来自任务头快照） */
  const parentOf = new Map<string, string>();
  for (const [agentId, node] of agentNodes) {
    const parent = node.job?.parentAgentId;
    if (parent) {
      parentOf.set(agentId, parent);
    }
  }

  /** 解析安全的父代理 id（环路或缺失时归顶层） */
  const safeParent = (agentId: string): string | undefined => {
    const parent = parentOf.get(agentId);
    if (!parent) {
      return undefined;
    }
    const seen = new Set<string>([agentId]);
    let cursor: string | undefined = parent;
    while (cursor) {
      if (seen.has(cursor)) {
        return undefined;
      }
      seen.add(cursor);
      cursor = parentOf.get(cursor);
    }
    return parent;
  };

  // info 第三遍：按父代理嵌套聚合节点（父缺失时保留占位节点）
  const rootUnits: TreeNode[] = [...rootLeaves];
  for (const [agentId, node] of agentNodes) {
    const parentId = safeParent(agentId);
    if (parentId) {
      ensureAgent(parentId).children.push(node);
    } else {
      rootUnits.push(node);
    }
  }

  /** 汇总子树状态（占位父节点继承子节点运行态与最早开始时间） */
  const settle = (node: TreeNode): void => {
    for (const child of node.children) {
      settle(child);
    }
    if (!node.job) {
      node.running = node.children.some((child) => child.running);
      node.startTime =
        node.children.reduce((min, child) => Math.min(min, child.startTime), Number.POSITIVE_INFINITY);
    }
  };
  for (const unit of rootUnits) {
    settle(unit);
  }

  /** 深度优先展开为展示行 */
  const rows: AsyncJobTreeRow[] = [];
  const walk = (units: TreeNode[], depth: number, rails: readonly boolean[]): void => {
    const ordered = [...units].sort(compareNodes);
    ordered.forEach((node, index) => {
      const last = index === ordered.length - 1;
      rows.push({
        key: node.key,
        ...(node.job ? { job: node.job } : {}),
        ...(node.agentId ? { agentId: node.agentId } : {}),
        placeholder: node.placeholder,
        hasChildren: node.children.length > 0,
        depth,
        rails,
        last,
      });
      if (node.children.length > 0) {
        walk(node.children, depth + 1, depth === 0 ? [] : [...rails, !last]);
      }
    });
  };
  walk(rootUnits, 0, []);
  return rows;
}

/** 树行首缩进导轨文案（文本树视觉，配合等宽字体展示） */
export function asyncJobTreeGuide(row: AsyncJobTreeRow): string {
  if (row.depth === 0) {
    return '';
  }
  const rails = row.rails.map((continues) => (continues ? '│ ' : '  ')).join('');
  return `${rails}${row.last ? '└ ' : '├ '}`;
}
