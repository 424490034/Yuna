// info Flow 消息流可视化 — 类型定义
// info 对齐 cherry-studio 消息流图数据模型

import type { YuanUIMessage } from '../../../types/message';

/** 消息角色 */
export type MessageRole = 'user' | 'assistant' | 'system' | 'tool';

/** 节点状态 */
export type NodeStatus = 'pending' | 'streaming' | 'success' | 'error' | 'paused';

/** 流图节点类型 */
export type FlowNodeType = 'message' | 'context-boundary';

/** 流图节点数据 */
export interface FlowNodeData {
  /** 索引签名 — 满足 React Flow 的 Record<string, unknown> 约束 */
  [key: string]: unknown;
  /** 消息 ID */
  messageId: string;
  /** 消息角色 */
  role: MessageRole;
  /** 预览文本（最多 2 行） */
  preview: string;
  /** 模型名称（短标签） */
  modelLabel?: string;
  /** 时间戳（ms） */
  createdAt: number;
  /** 节点状态 */
  status: NodeStatus;
  /** 是否在当前活跃路径上 */
  isActivePath: boolean;
  /** 是否为非活跃分支（淡化显示） */
  isInactiveBranch: boolean;
  /** 是否为上下文边界节点 */
  isContextBoundary: boolean;
  /** 是否为输入草稿（流式输入中的占位） */
  isInputDraft: boolean;
  /** 关联的 YuanUIMessage 引用（用于 hover 预览） */
  message?: YuanUIMessage;
  /** 节点点击回调 */
  onClick?: (nodeId: string, messageId: string) => void;
}

/** 流图边的状态类型 */
export type EdgeState = 'active' | 'default' | 'inactive' | 'sibling';

/** 流图统计信息 */
export interface FlowStats {
  /** 节点总数 */
  nodeCount: number;
  /** 分支总数 */
  branchCount: number;
  /** 活跃路径长度 */
  activePathLength: number;
}

/** FlowGraph 组件 Props */
export interface FlowGraphProps {
  /** 消息列表 */
  messages: YuanUIMessage[];
  /** 节点点击回调 */
  onNodeClick?: (nodeId: string, messageId: string) => void;
  /** 节点右键回调（用于上下文菜单） */
  onNodeContextMenu?: (nodeId: string, messageId: string, event: React.MouseEvent) => void;
  /** 当前选中节点 ID */
  activeNodeId?: string;
  /** 是否只读（不可交互） */
  readonly?: boolean;
  /** 最大显示节点数 */
  maxNodes?: number;
}

/** 活跃路径上的消息 ID 集合 */
export type ActivePathSet = Set<string>;

/** 构建后的流图数据 */
export interface FlowGraphData {
  /** 节点 ID 列表（用于布局） */
  nodeIds: string[];
  /** 边列表 */
  edges: Array<{
    source: string;
    target: string;
    state: EdgeState;
  }>;
  /** 活跃路径集合 */
  activePath: ActivePathSet;
  /** 统计信息 */
  stats: FlowStats;
}
