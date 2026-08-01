// info Agent Session 后台任务类型
// info 运行时无关的后台工作，其生命周期超出产生它的轮次
// info 驱动层将原生任务载荷规范化为应用自有形状后再跨越运行时边界传递

// info 标准化 AgentTaskEventPart 数据（内联类型，避免跨进程依赖）
interface AgentTaskEventPartData {
  // info 子智能体标识
  agentId: string;
  // info 子智能体显示名称
  agentName: string;
  // info 子任务描述
  task: string;
  // info 执行状态
  status: 'running' | 'completed' | 'error';
  // info 子智能体的输出 parts
  parts: Record<string, unknown>[];
  // info 错误信息
  error?: string;
  // info 输出内容
  output?: string;
  // info token 用量
  tokenUsage?: { input: number; output: number };
}

// info 后台任务
export type AgentSessionBackgroundTask = {
  // info 任务唯一标识
  id: string;
  // info 任务类型
  type: string;
  // info 任务描述
  description: string;
  // info 驱动层提供的根工具调用 ID（当原生协议显式关联启动回执时）
  toolCallId?: string;
};

// info REPLACE 语义：驱动层在每次成员变更时发布完整集合，消费端整体替换列表而非逐对匹配任务生命周期边界
// info 因此即使遗漏单个 bookend 事件也不会导致"运行中"指示器卡死
// info 该级别按运行时连接维护，主机在连接建立或断开时重置
export type AgentSessionBackgroundTasks = AgentSessionBackgroundTask[];

// info 共享缓存 key 生成函数
export const AGENT_SESSION_BACKGROUND_TASKS_CACHE_KEY = (
  sessionId: string,
) => `agent.session.background_tasks.${sessionId}` as const;

// info 当前运行时连接的最新任务生命周期事件
// info 在轮次内，相同事件也作为隐藏消息 parts 落地到历史记录中
// info 此缓存仍然是该轮次结束后每个任务后台状态的权威实时数据源
// info 按任务 id 键控，驱动层不得通过聚合任务快照与此事件流进行关联推断身份
// info 除非其原生协议明确保证该关联关系
export type AgentSessionTaskEvents = Record<string, AgentTaskEventPartData>;

// info 共享缓存 key 生成函数
export const AGENT_SESSION_TASK_EVENTS_CACHE_KEY = (
  sessionId: string,
) => `agent.session.task_events.${sessionId}` as const;