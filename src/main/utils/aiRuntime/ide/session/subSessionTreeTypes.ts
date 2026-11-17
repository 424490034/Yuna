/**
 * 子会话树类型
 *
 * 口径：
 * - 子会话以线程 id 标识，可关联既有快照 id 与工作区键；
 * - 生命周期状态与线程归档语义保持一致（active/archived/deleted/killed）。
 */

/** 子会话生命周期状态 */
export type SubSessionStatus = 'active' | 'archived' | 'deleted' | 'killed';

/** 子会话存储记录 */
export interface SubSessionRecord {
  /** 子会话线程 id */
  threadId: string;
  /** 父会话线程 id（根会话为空） */
  parentThreadId?: string | null;
  /** 生命周期状态 */
  status?: SubSessionStatus;
  /** 关联快照 id */
  snapshotId?: string;
  /** 工作区键 */
  workspaceKey?: string;
  /** 创建时间（毫秒） */
  createdAt?: number;
}

/** 树节点 */
export interface SubSessionTreeNode extends SubSessionRecord {
  /** 父会话线程 id */
  parentThreadId: string | null;
  /** 生命周期状态 */
  status: SubSessionStatus;
  /** 树深度（根为 0） */
  depth: number;
  /** 直接子会话线程 id（稳定排序） */
  childThreadIds: string[];
}

/** 子会话树 */
export interface SubSessionTree {
  /** 根会话线程 id（稳定排序） */
  roots: string[];
  /** 节点索引 */
  nodes: Record<string, SubSessionTreeNode>;
  /** 实际最大深度 */
  maxDepth: number;
}

/** 构建选项 */
export interface BuildSubSessionTreeOptions {
  /** 最大深度（根为 0；缺省 8） */
  maxDepth?: number;
}

/** 子会话导航信息 */
export interface SubSessionNavigation {
  /** 当前节点 */
  current: SubSessionTreeNode;
  /** 根到父的祖先链 */
  ancestors: string[];
  /** 直接子会话 */
  children: string[];
  /** 同父兄弟会话（不含自身） */
  siblings: string[];
  /** 所在树的根会话 id */
  rootId: string;
}

/** 父会话生命周期动作 */
export type SubSessionLifecycleAction = 'delete' | 'archive';

/** 子会话处置策略 */
export type SubSessionChildPolicy = 'cascade' | 'reparent' | 'detach';

/** 生命周期应用入参 */
export interface ApplySubSessionLifecycleInput {
  /** 现有树 */
  tree: SubSessionTree;
  /** 被删除/归档的父会话 */
  parentThreadId: string;
  /** 动作 */
  action: SubSessionLifecycleAction;
  /** 子会话处置策略（缺省 cascade） */
  childPolicy?: SubSessionChildPolicy;
}

/** 生命周期应用结论 */
export interface SubSessionLifecycleResult {
  /** 更新后的树 */
  tree: SubSessionTree;
  /** 受影响的会话 id（稳定排序） */
  affectedThreadIds: string[];
}

/** 子会话树错误码 */
export type SubSessionTreeErrorCode =
  | 'INVALID_THREAD_ID'
  | 'DUPLICATE_THREAD'
  | 'MISSING_PARENT'
  | 'SELF_PARENT'
  | 'CYCLE_DETECTED'
  | 'DEPTH_EXCEEDED'
  | 'MISSING_THREAD';

/** 子会话树错误 */
export class SubSessionTreeError extends Error {
  /** 稳定错误码 */
  readonly code: SubSessionTreeErrorCode;

  /** 相关会话 id */
  readonly threadId?: string;

  constructor(code: SubSessionTreeErrorCode, message: string, threadId?: string) {
    super(message);
    this.name = 'SubSessionTreeError';
    this.code = code;
    this.threadId = threadId;
  }
}
