/**
 * 消息路由绑定类型定义
 * 包含绑定规则、匹配条件、路由配置等
 */

/* 绑定匹配类型 */
export type BindingMatchKind = 'peer' | 'guild' | 'team' | 'account' | 'channel';

/* 绑定匹配条件 */
export interface BindingMatch {
  peer?: {
    kind: 'direct' | 'group' | 'channel';
    id: string;
  };
  guildId?: string;
  teamId?: string;
  roles?: string[];
  userId?: string;
}

/* 绑定规则 */
export interface BindingRule {
  id: string;
  agentId: string;
  channel: string;
  accountId?: string;
  match?: BindingMatch;
  comment?: string;
  priority?: number;
  enabled: boolean;
  createdAt: number;
  updatedAt?: number;
}

/* 绑定规则创建参数 */
export interface CreateBindingParams {
  agentId: string;
  channel: string;
  accountId?: string;
  match?: BindingMatch;
  comment?: string;
  priority?: number;
  enabled?: boolean;
}

/* 绑定规则更新参数 */
export interface UpdateBindingParams {
  id: string;
  agentId?: string;
  channel?: string;
  accountId?: string;
  match?: BindingMatch;
  comment?: string;
  priority?: number;
  enabled?: boolean;
}

/* 绑定规则列表响应 */
export interface BindingListResponse {
  success: boolean;
  error?: string;
  bindings: BindingRule[];
  totalCount: number;
}

/* 绑定规则操作响应 */
export interface BindingActionResponse {
  success: boolean;
  error?: string;
  binding?: BindingRule;
}

/* 渠道信息 */
export interface ChannelInfo {
  channelType: string;
  channelName: string;
  accountId: string;
  accountName: string;
  status: 'connected' | 'connecting' | 'disconnected' | 'error';
  agentId?: string;
}

/* 路由可视化节点 */
export interface BindingNode {
  id: string;
  label: string;
  type: 'channel' | 'agent' | 'account';
  status?: string;
  icon?: string;
}

/* 路由可视化边 */
export interface BindingEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  enabled: boolean;
  matchType?: string;
}

/* 路由可视化图数据 */
export interface BindingGraphData {
  nodes: BindingNode[];
  edges: BindingEdge[];
}

/* 路由匹配测试参数 */
export interface BindingTestParams {
  channel: string;
  accountId?: string;
  peerId?: string;
  guildId?: string;
  teamId?: string;
  roles?: string[];
  messageContent?: string;
}

/* 路由匹配测试结果 */
export interface BindingTestResult {
  matched: boolean;
  agentId?: string;
  agentName?: string;
  ruleId?: string;
  matchReason?: string;
}

/* 路由统计信息 */
export interface BindingStats {
  totalBindings: number;
  enabledBindings: number;
  disabledBindings: number;
  bindingsByChannel: Record<string, number>;
  bindingsByAgent: Record<string, number>;
}
