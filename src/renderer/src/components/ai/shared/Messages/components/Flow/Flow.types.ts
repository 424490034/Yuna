// info Flow 消息流可视化 — 类型定义

import type { YuanUIMessage } from '../../../types/message';

// info 流节点类型
export type FlowNodeType =
  | 'message'       // 普通消息
  | 'branch'        // 分支消息
  | 'tool-call'     // 工具调用
  | 'tool-result'   // 工具结果
  | 'agent-task'    // Agent 子任务
  | 'error';        // 错误

// info 流节点
export interface FlowNode {
  /** 节点唯一 ID */
  id: string;
  /** 节点类型 */
  type: FlowNodeType;
  /** 显示标签 */
  label: string;
  /** 子标题（角色或摘要） */
  subtitle?: string;
  /** 关联的消息 ID */
  messageId: string;
  /** 层级深度（用于布局） */
  depth: number;
  /** 节点状态 */
  status?: 'pending' | 'running' | 'success' | 'error' | 'paused';
  /** 节点数据引用 */
  data?: Record<string, unknown>;
}

// info 流边类型
export type FlowEdgeType =
  | 'parent'       // 父子消息关系
  | 'branch'       // 分支关系
  | 'tool-call'    // 工具调用→结果
  | 'execution';   // Agent 执行链

// info 流边
export interface FlowEdge {
  /** 源节点 ID */
  sourceId: string;
  /** 目标节点 ID */
  targetId: string;
  /** 边类型 */
  type: FlowEdgeType;
  /** 显示标签 */
  label?: string;
}

// info 流图数据
export interface FlowGraphData {
  /** 节点列表 */
  nodes: FlowNode[];
  /** 边列表 */
  edges: FlowEdge[];
}

// info 布局后的节点位置
export interface LayoutNode extends FlowNode {
  /** X 坐标 */
  x: number;
  /** Y 坐标 */
  y: number;
  /** 宽度 */
  width: number;
  /** 高度 */
  height: number;
}

// info 布局后的边
export interface LayoutEdge extends FlowEdge {
  /** 路径点列表 */
  pathPoints: Array<{ x: number; y: number }>;
}

// info FlowGraph 组件 Props
export interface FlowGraphProps {
  /** 消息列表 */
  messages: YuanUIMessage[];
  /** 节点点击回调 */
  onNodeClick?: (nodeId: string, messageId: string) => void;
  /** 当前选中节点 ID */
  activeNodeId?: string;
  /** 是否只读（不可交互） */
  readonly?: boolean;
  /** 最大显示节点数 */
  maxNodes?: number;
}