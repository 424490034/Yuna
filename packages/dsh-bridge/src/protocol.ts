/**
 * 宿主 ↔ dsh-bridge 侧信道（每连接独立 unix socket / 命名管道）的线协议契约。
 * 插件（dsh 子进程）与驱动（宿主主进程）共享同一份定义。
 *
 * 帧结构与请求/响应关联复用 dsh 自身的 `JsonRpcLineTransport`
 * （`@deepseek-ai/dsh-sdk-protocol`，两端锁定同一版本），
 * 因此子进程的两条通道共享同一线模型。方法词表由宿主持有：
 * dsh 的 `HarnessSdkRequestMap` 只开放三个方法且服务端对其他方法抛错，
 * 因此 open / cancel / policy / context / command / tool / approval 必须定义在此。
 */

// 线安全设计（dsh 保持该子路径不引入 cordis），且两端锁定同一 rc —
// 可以安全上线传输，不同于更宽泛的 ContentBlock。
import type { AssistantStreamFrame } from '@deepseek-ai/dsh-agent'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { AskUserQuestionAnswer, AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions/types'

export type {
  AskUserQuestionAnswer,
  AskUserQuestionAnswerItem,
  AskUserQuestionItem
} from '@deepseek-ai/dsh-user-questions/types'

// 侧信道 socket 路径环境变量
export const BRIDGE_SOCKET_ENV = 'YUAN_DSH_BRIDGE_SOCK'
// 握手令牌环境变量
export const BRIDGE_TOKEN_ENV = 'YUAN_DSH_BRIDGE_TOKEN'

// 权限模式集合
export type BridgePermissionMode = 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions'

/**
 * 线上自有定义 — 刻意不用 dsh 的 TextBlock：
 * socket schema 不应随 rc 依赖漂移，且 dsh 更宽的 ContentBlock
 * （图片附件引用为子进程本地）无法跨此线传输。
 */
export interface BridgeTextBlock {
  type: 'text'
  text: string
}

// 桥接工具描述符
export interface BridgeToolDescriptor {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

// 桥接工具调用结果
export interface BridgeToolCallResult {
  text: string
  data?: unknown
}

/** 宿主在 open 与 reconcile 时推送的数据驱动策略状态。 */
export interface BridgePolicy {
  // 权限模式
  permissionMode: BridgePermissionMode
  // 禁用工具名单
  disabledTools: string[]
  /** 规范化根目录（工作区 + agent 数据目录），read/edit 快速通道仅在其内生效。 */
  allowedRoots: string[]
  /** 归类为只读的 dsh 内置工具名（根目录内任何模式自动放行）。 */
  readTools: string[]
  /** 归类为编辑的 dsh 内置工具名（acceptEdits 下根目录内自动放行）。 */
  editTools: string[]
  /** 无需逐次审批即可运行的第一方桥接工具。 */
  autoApprovedTools: string[]
  /** 需逐次审批的敏感桥接工具；Full Access 模式解除普通条目。 */
  approvalRequiredTools: string[]
  /** 即使在 bypassPermissions 下仍需真人审批的工具。 */
  nonBypassableApprovalTools: string[]
  /**
   * plan 模式激活时，除受限读取外唯一可执行的工具集合。
   * 由宿主计算的闭合清单（dsh plan 模式自身不做任何强制）—
   * 尤其必须排除 subagent 工具，否则会绕过只读限制。
   */
  planSafeTools: string[]
}

/** 持久目录（`subagent/list`）中一个可继续的子代理。 */
export interface BridgeSubagentChild {
  id: string
  label: string
  /** `ready` = 仅存在于存储中；可恢复、非终止态。 */
  status: 'running' | 'idle' | 'ready'
}

/** `ctx.tokenMeter.measure()` 压力值 + 可选的启发式细分投影。 */
export interface BridgeContextUsage {
  totalTokens: number
  systemTokens?: number
  toolsTokens?: number
  messageTokens?: number
}

/**
 * `handled: false` = 非注册命令（准入未命中）— 属成功而非错误：
 * 宿主回退为把该行作为普通提示词发送。`kind`/`text` 转发自 `command/done`。
 */
export interface BridgeCommandResult {
  handled: boolean
  kind?: 'success' | 'error'
  text?: string
}

/** 宿主→插件 请求方法及其参数与结果形状。 */
export interface BridgeHostRequestMap {
  'session/open': {
    params: {
      sessionId: string
      provider: string
      model: string
      maxTokens?: number
      cwd: string
      resume: boolean
      policy: BridgePolicy
      tools: BridgeToolDescriptor[]
    }
    result: Record<string, never>
  }
  'session/prompt': {
    params: { sessionId: string; contentBlocks: BridgeTextBlock[] }
    result: Record<string, never>
  }
  'session/cancel': { params: { sessionId: string }; result: Record<string, never> }
  'policy/update': { params: { sessionId: string; policy: BridgePolicy }; result: Record<string, never> }
  'context/usage': { params: { sessionId: string }; result: BridgeContextUsage }
  /** 通过运行时 `ctx.commands` 注册表分发的一条斜杠命令行。 */
  'command/execute': { params: { sessionId: string; line: string }; result: BridgeCommandResult }
  /** 选择 plan 模式；`outcome` 转发 `ctx.planMode.set`（回合开启期间为 `queued`）。 */
  'plan/set': {
    params: { sessionId: string; active: boolean }
    result: { outcome: 'committed' | 'queued' | 'cancelled' | 'noop' }
  }
  /** 代表用户停止某个子代理的当前回合；子代理不存在时按无操作接受。 */
  'subagent/interrupt': { params: { sessionId: string; childSessionId: string }; result: Record<string, never> }
  /** 某会话的持久可继续子代理目录，用于重连时重建任务列表。 */
  'subagent/list': { params: { sessionId: string }; result: { children: BridgeSubagentChild[] } }
}

/** 插件→宿主 请求方法。`ready` 是认证握手，必须为第一个请求。 */
export interface BridgePluginRequestMap {
  ready: { params: { pid: number; token: string }; result: Record<string, never> }
  'approval/ask': {
    params: {
      sessionId: string
      /** 请求发出时该会话日志的最末事件序号（宿主据此对齐审批与流式块） */
      sessionEventSeq: SessionEvent['seq']
      toolName: string
      callId?: ToolCallId
      args?: unknown
      reason?: string
    }
    result: { outcome: 'allowed-once' | 'rejected'; rejectionReason?: string }
  }
  'tool/call': {
    /** `sessionId` 恒为根会话 id — 宿主拒绝子会话 id。 */
    params: { sessionId: string; callId: string; name: string; args: unknown }
    result: BridgeToolCallResult
  }
  /** 一次 `ctx.userQuestions` 询问（目前仅 plan 审阅会到达）中继到宿主 UI。 */
  'question/ask': {
    params: {
      sessionId: string
      /** 请求发出时该会话日志的最末事件序号 */
      sessionEventSeq: SessionEvent['seq']
      /** 从插件权威会话日志关联出的精确 `exit_plan_mode` 调用。 */
      callId: ToolCallId
      questions: AskUserQuestionItem[]
    }
    result: AskUserQuestionAnswer
  }
}

/** 插件→宿主 通知。JSON-RPC 无取消语义，因此 `tool/cancel` 携带
 *  bridge 自有的 `callId`（独立于传输层请求 id）。 */
export interface BridgeNotificationMap {
  'tool/cancel': { sessionId: string; callId: string }
  /** 实时助手流帧（0.3 起会话日志不再记录增量 chunk，由进程内事件转发） */
  'assistant/stream': { sessionId: string; frame: AssistantStreamFrame }
  /**
   * 一个 subagent 驻留纪元的开始或终止边（`ctx.on('subagent/start'|'end')`）。
   * 每个纪元各触发一次 — 被 `send_message` 冷恢复的可继续子代理会开启新纪元 —
   * 因此宿主以其（而非 SDK 线上的 `subagent.started`，其起止非 1:1）
   * 作为血缘准入的键。
   */
  'subagent/lifecycle': {
    phase: 'start' | 'end'
    runId: string
    childSessionId: string
    parentSessionId: string
    provider: string
    /** `end` 时存在：`completed` | `aborted` | `error` | `max-tokens` | `refusal` | 未来变体。 */
    stopReason?: string
  }
}

// 宿主请求参数快捷类型
export type BridgeHostParams<M extends keyof BridgeHostRequestMap> = BridgeHostRequestMap[M]['params']
