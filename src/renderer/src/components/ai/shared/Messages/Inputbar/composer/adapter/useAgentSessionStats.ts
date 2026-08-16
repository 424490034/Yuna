// info Agent 会话压缩状态 hook
// info 后端 Agent 会话（AgentSessionRuntimeService）在压缩开始/完成时更新 compacting 字段，
// info 但渲染层 Agent 场景（AgentChatContent → AgentComposer）走 POST 语义，无流式事件订阅，
// info 压缩状态无法实时到达前端，此处固定返回 idle 作为已知降级。

export interface AgentSessionCompactionState {
  // info 压缩状态：idle 空闲 / compacting 压缩中 / completed 已完成
  status: 'idle' | 'compacting' | 'completed';
}

// info 会话压缩状态（当前无事件源，恒 idle；待 Agent 会话流事件接入后补充订阅逻辑）
export function useAgentSessionCompaction(): AgentSessionCompactionState {
  return { status: 'idle' };
}
