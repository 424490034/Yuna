/**
 * 会话分支图数据类型：与主进程 sessionGraph 投影同形。
 */

/** 消息子项（assistant 内容块投影） */
export interface SessionGraphBlock {
  /** 子项类型：思考 / 正文 / 工具调用 */
  kind: 'thinking' | 'text' | 'tool';
  /** 展示文本：思考/正文为预览，工具为名称 */
  text: string;
}

/** 图节点（布局数据源） */
export interface SessionGraphNode {
  /** 条目 id（与消息 id 同一来源） */
  id: string;
  /** 重挂后的父条目 id（根为 null） */
  parentId: string | null;
  /** 条目种类 */
  kind: string;
  /** 消息角色（非消息条目缺省） */
  role?: string;
  /** 单行预览正文 */
  text: string;
  /** assistant 消息逐项子项（仅当存在内容块） */
  blocks?: SessionGraphBlock[];
  /** 消息终态标注（失败 / 中止） */
  status?: string;
  /** 子树末端数（分支计数；叶节点为 1） */
  branchCount: number;
  /** 条目时间戳 */
  timestamp: number;
}

/** 图投影结果 */
export interface SessionGraphPayload {
  /** 全部保留节点 */
  nodes: SessionGraphNode[];
  /** 当前活动 leaf */
  currentLeafId: string | null;
}
