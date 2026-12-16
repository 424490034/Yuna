/**
 * dsh (Cordis) 插件：运行时连接的控制平面。
 * 会话打开（创建/恢复）与提示经侧信道 socket 到达；
 * 工具策略在本地执行（`tools/pre-execute` + guard），交互
 * 审批往返宿主。仅命名导出 —— default 导出会被加载器解包，
 * 丢失 `inject`（dsh 事故复盘 0001）。
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-commands'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-plan-mode'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-subagent'
import type {} from '@deepseek-ai/dsh-token-meter'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ApprovalRequest } from '@deepseek-ai/dsh-user-approval'
import { type AskUserQuestionRequest, UserQuestionError } from '@deepseek-ai/dsh-user-questions'

import { type BridgeLink, connectBridgeLink } from './link'
import { decideDelegatedToolCall, decideToolCall, detectGlobalInstall } from './policy'
import {
  BRIDGE_SOCKET_ENV,
  BRIDGE_TOKEN_ENV,
  type BridgeCommandResult,
  type BridgeContextUsage,
  type BridgeHostParams,
  type BridgePolicy,
  type BridgeSubagentChild,
  type BridgeToolDescriptor
} from './protocol'

// 插件名
export const name = 'dsh-bridge'
// 注入的服务列表
export const inject = ['approval', 'agents', 'tools', 'tokenMeter', 'subagents', 'userQuestions', 'planMode']

/** 桥接 execute 解析的规范值；`output.schema` 声明同一契约。 */
interface BridgeToolOutputValue {
  text: string
  data?: unknown
}

// 已注册桥接工具的登记结构
interface RegisteredBridgeTool {
  descriptorKey: string
  sessions: Set<string>
  dispose: () => void
}

// 无 Config schema：env 即通道（YAML `config` 需要额外 Schemastery schema）
export function apply(ctx: Context): void {
  const socketPath = process.env[BRIDGE_SOCKET_ENV]
  const bridgeToken = process.env[BRIDGE_TOKEN_ENV]
  if (!socketPath || !bridgeToken) {
    // 仅 stderr —— stdout 是 SDK 的 JSON-RPC 通道
    console.error(`[dsh-bridge] ${!socketPath ? BRIDGE_SOCKET_ENV : BRIDGE_TOKEN_ENV} is not set; bridge disabled`)
    return
  }
  delete process.env[BRIDGE_TOKEN_ENV]

  // 每会话策略表
  const policies = new Map<string, BridgePolicy>()
  // 已注册桥接工具表
  const registeredTools = new Map<string, RegisteredBridgeTool>()
  // 会话→工具名集合
  const sessionTools = new Map<string, Set<string>>()
  /** 按 sessionId 索引的在途命令分发 —— 由 `session/cancel` 请求中止。 */
  const pendingCommands = new Map<string, AbortController>()

  const link: BridgeLink = connectBridgeLink({ socketPath, onRequest: handleRequest })
  // 除非这是第一个请求且令牌匹配，宿主会销毁 socket
  link.request('ready', { pid: process.pid, token: bridgeToken }).catch((error) => {
    console.error('[dsh-bridge] host rejected the ready handshake:', error)
  })
  ctx.effect(
    () => () => {
      for (const sessionId of [...sessionTools.keys()]) disposeTools(sessionId)
    },
    'dsh-bridge.tools'
  )

  /** 宿主→插件分发；拒绝将成为 JSON-RPC 错误响应。 */
  async function handleRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'session/open':
        return openSession(params as BridgeHostParams<'session/open'>)
      case 'session/prompt': {
        const { sessionId, contentBlocks } = params as BridgeHostParams<'session/prompt'>
        requireAgent(sessionId).followup(createUserMessage({ content: contentBlocks, source: { kind: 'user' } }))
        return {}
      }
      case 'session/cancel': {
        const { sessionId } = params as BridgeHostParams<'session/cancel'>
        pendingCommands.get(sessionId)?.abort()
        requireAgent(sessionId).cancel({ kind: 'user' })
        return {}
      }
      case 'command/execute':
        return executeCommand(params as BridgeHostParams<'command/execute'>)
      case 'policy/update': {
        const { sessionId, policy } = params as BridgeHostParams<'policy/update'>
        policies.set(sessionId, policy)
        return {}
      }
      case 'plan/set': {
        const { sessionId, active } = params as BridgeHostParams<'plan/set'>
        return { outcome: ctx.planMode.set(requireAgent(sessionId), active) }
      }
      case 'subagent/interrupt': {
        const { sessionId, childSessionId } = params as BridgeHostParams<'subagent/interrupt'>
        ctx.subagents.interrupt(SessionId(childSessionId), {
          kind: 'user',
          parentSessionId: SessionId(sessionId)
        })
        return {}
      }
      case 'subagent/list': {
        const { sessionId } = params as BridgeHostParams<'subagent/list'>
        const entries = await ctx.subagents.listChildren(SessionId(sessionId))
        const children: BridgeSubagentChild[] = []
        for (const entry of entries) {
          // 一次性子代理不可继续，诊断不是任务
          if (entry.kind !== 'child' || entry.mode !== 'continuable') continue
          const live = ctx.agents.get(entry.id)
          children.push({
            id: entry.id,
            label: entry.label,
            status: live === undefined ? 'ready' : live.status === 'running' ? 'running' : 'idle'
          })
        }
        return { children }
      }
      case 'context/usage': {
        const { sessionId } = params as BridgeHostParams<'context/usage'>
        const agent = requireAgent(sessionId)
        const usage: BridgeContextUsage = { totalTokens: ctx.tokenMeter.measure(agent.session).totalTokens }
        // 启发式组分挂接在可选投影缝上；无投影时总量独立成立
        const breakdown = ctx.get('sessionProjections')?.snapshot(agent.session).values.contextBreakdown
        if (breakdown) {
          usage.systemTokens = breakdown.systemTokens
          usage.toolsTokens = breakdown.toolsTokens
          usage.messageTokens = breakdown.messageTokens
        }
        return usage
      }
      default:
        throw new Error(`unknown bridge method "${method}"`)
    }
  }

  // 打开（创建或恢复）会话
  async function openSession(params: BridgeHostParams<'session/open'>): Promise<Record<string, never>> {
    policies.set(params.sessionId, params.policy)
    const agentOptions = {
      provider: params.provider,
      model: params.model,
      ...(params.maxTokens === undefined ? {} : { maxTokens: params.maxTokens })
    }
    try {
      replaceTools(params.sessionId, params.tools)
      if (params.resume) {
        try {
          const resumed = await ctx.agents.resume({ resumeSessionId: SessionId(params.sessionId), agentOptions })
          if (resumed.agent.session.header.cwd !== params.cwd) {
            await resumed.dispose()
            throw new Error(
              `persisted dsh session cwd ${JSON.stringify(resumed.agent.session.header.cwd)} does not match ${JSON.stringify(params.cwd)}`
            )
          }
        } catch (error) {
          if (!isMissingSessionError(error)) throw error
          // 该 id 尚无持久化日志 —— 降级为全新创建
          await ctx.agents.create({
            sessionId: SessionId(params.sessionId),
            meta: { cwd: params.cwd },
            agentOptions
          })
        }
      } else {
        await ctx.agents.create({
          sessionId: SessionId(params.sessionId),
          meta: { cwd: params.cwd },
          agentOptions
        })
      }
      return {}
    } catch (error) {
      policies.delete(params.sessionId)
      disposeTools(params.sessionId)
      throw error
    }
  }

  // 执行一条斜杠命令
  async function executeCommand(params: BridgeHostParams<'command/execute'>): Promise<BridgeCommandResult> {
    const agent = requireAgent(params.sessionId)
    const commands = ctx.get('commands')
    // 未组装注册表 —— 宿主把该行视为普通提示词
    if (!commands) return { handled: false }
    const controller = new AbortController()
    pendingCommands.set(params.sessionId, controller)
    try {
      const execution = await commands.execute(agent, params.line, [], controller.signal)
      if (execution === undefined) return { handled: false }
      return {
        handled: true,
        kind: execution.result.kind,
        ...(execution.result.text === undefined ? {} : { text: execution.result.text })
      }
    } finally {
      if (pendingCommands.get(params.sessionId) === controller) pendingCommands.delete(params.sessionId)
    }
  }

  // 获取会话的存活 agent，不存在则抛错
  function requireAgent(sessionId: string) {
    const agent = ctx.agents.get(SessionId(sessionId))
    if (!agent) throw new Error(`no live agent for session "${sessionId}"`)
    return agent
  }

  // 整体替换会话的桥接工具集
  function replaceTools(sessionId: string, tools: BridgeToolDescriptor[]): void {
    const descriptors = new Map<string, { tool: BridgeToolDescriptor; key: string }>()
    for (const tool of tools) {
      if (descriptors.has(tool.name)) throw new Error(`duplicate bridge tool descriptor "${tool.name}"`)
      const key = JSON.stringify(tool)
      const existing = registeredTools.get(tool.name)
      if (existing && existing.descriptorKey !== key && [...existing.sessions].some((id) => id !== sessionId)) {
        throw new Error(`bridge tool "${tool.name}" has conflicting descriptors across sessions`)
      }
      descriptors.set(tool.name, { tool, key })
    }

    disposeTools(sessionId)
    const attached: string[] = []
    try {
      for (const [toolName, { tool, key }] of descriptors) {
        let registration = registeredTools.get(toolName)
        if (!registration) {
          registration = {
            descriptorKey: key,
            sessions: new Set(),
            dispose: ctx.tools.register(toToolDefinition(tool))
          }
          registeredTools.set(toolName, registration)
        }
        registration.sessions.add(sessionId)
        attached.push(toolName)
      }
      sessionTools.set(sessionId, new Set(attached))
    } catch (error) {
      for (const toolName of attached.reverse()) detachTool(toolName, sessionId)
      throw error
    }
  }

  // 释放会话的全部桥接工具
  function disposeTools(sessionId: string): void {
    const toolNames = sessionTools.get(sessionId)
    sessionTools.delete(sessionId)
    for (const toolName of [...(toolNames ?? [])].reverse()) detachTool(toolName, sessionId)
  }

  // 从会话脱离单个工具；无会话引用时注销
  function detachTool(toolName: string, sessionId: string): void {
    const registration = registeredTools.get(toolName)
    if (!registration) return
    registration.sessions.delete(sessionId)
    if (registration.sessions.size > 0) return
    registeredTools.delete(toolName)
    registration.dispose()
  }

  // 描述符转 dsh 工具定义
  function toToolDefinition(tool: BridgeToolDescriptor): ToolDefinition {
    return {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
      output: {
        schema: {
          type: 'object',
          properties: { text: { type: 'string' }, data: {} },
          required: ['text'],
          additionalProperties: false
        },
        render(_args, value) {
          // 注册表已在 render 前按 output.schema 校验 `value`，断言仅为复述
          return [{ type: 'text', text: (value as unknown as BridgeToolOutputValue).text }]
        }
      },
      execute(args, exec) {
        // 委派 agent 解析到其根：sessionTools 与宿主均以根会话 id 为键
        const sessionId = exec.agent === undefined ? undefined : rootSessionOf(exec.agent)
        if (!sessionId || !sessionTools.get(sessionId)?.has(tool.name)) {
          return Promise.reject(new Error(`bridge tool "${tool.name}" is unavailable for this session`))
        }
        return link.callTool({ sessionId, name: tool.name, args }, exec.signal)
      }
    }
  }

  // 将 `ctx.userQuestions` 的询问（plan 审阅）中继到宿主 UI；中止即调用
  // 方的拆除/取消，必须以该缝自身的错误码浮出
  ctx.on('user-questions/request', async (request) => {
    try {
      return await link.request(
        'question/ask',
        {
          sessionId: request.agent?.id ?? '',
          ...correlatePlanReviewCall(request),
          questions: request.questions
        },
        request.signal
      )
    } catch (error) {
      if (request.signal?.aborted) {
        throw new UserQuestionError('the ask was aborted before the user answered', 'ASK_ABORTED', {
          cause: error instanceof Error ? error : undefined
        })
      }
      throw error
    }
  })

  // 0.3 起模型流增量不再写入会话事件，转发进程内 assistant-stream 帧供宿主实时渲染
  ctx.on(
    'agent/assistant-stream',
    ({ agent, frame }) => {
      link.notify('assistant/stream', { sessionId: agent.session.id, frame })
    },
    { global: true }
  )

  // 每纪元驻留边（冷恢复开启新纪元）。父 id 在 start 时子 agent 存活期间读取并缓存供 end 使用
  const subagentRunParents = new Map<string, string>()
  ctx.on('subagent/start', (info) => {
    const parentSessionId = ctx.agents.get(info.id)?.session.header.parentSession
    if (parentSessionId === undefined) return
    subagentRunParents.set(info.runId, parentSessionId)
    link.notify('subagent/lifecycle', {
      phase: 'start',
      runId: info.runId,
      childSessionId: info.id,
      parentSessionId,
      provider: info.provider
    })
  })
  ctx.on('subagent/end', (info) => {
    const parentSessionId = subagentRunParents.get(info.runId)
    subagentRunParents.delete(info.runId)
    if (parentSessionId === undefined) return
    link.notify('subagent/lifecycle', {
      phase: 'end',
      runId: info.runId,
      childSessionId: info.id,
      parentSessionId,
      provider: info.provider,
      stopReason: info.stopReason
    })
  })

  /** 桥接策略键：根祖先的会话 id（宿主策略按根划分）。 */
  function rootSessionOf(agent: Agent): string {
    let current = agent
    // 沿父链上溯直至根（无父会话或中间层已死亡）
    for (;;) {
      const parentId = current.session.header.parentSession
      if (parentId === undefined) return current.id
      const parent = ctx.agents.get(parentId)
      // 死亡中间层无法跨越；其 id 在其为根时仍命名该策略
      if (parent === undefined) return parentId
      current = parent
    }
  }

  // 工具执行前策略挂载点
  ctx.on('tools/pre-execute', async (exec, next) => {
    const agent = exec.agent
    // 非 agent 调用：交给 dsh 自身链（对 ask 时故障关闭）
    if (agent === undefined) return next()
    const delegated = agent.session.header.parentSession !== undefined
    const policy = policies.get(rootSessionOf(agent))
    if (policy === undefined) {
      // 非桥接根会话保持 dsh 链；根策略不可达的委派 agent 故障关闭（此处每个根都由桥接打开）
      if (!delegated) return next()
      return {
        kind: 'deny' as const,
        reason: `no bridge policy is reachable for delegated agent "${agent.id}"`
      }
    }
    return delegated
      ? decideDelegatedToolCall(policy, exec.name, exec.arguments)
      : decideToolCall(policy, exec.name, exec.arguments)
  })

  // 硬守卫：任何模式（含 bypass）生效，且免疫后续监听器
  ctx.tools.guard((exec) => {
    if (exec.name !== 'bash' && exec.name !== 'pwsh') return undefined
    const command = (exec.arguments as { command?: unknown } | null | undefined)?.command
    if (typeof command !== 'string' || !command.trim()) return undefined
    const reason = detectGlobalInstall(command)
    if (reason === null) return undefined
    return `Blocked to avoid cross-agent dependency pollution: ${reason}. Install into the current project instead (e.g. \`bun install <pkg>\`, or \`uv run --with <pkg> python\`); for one-off tools use \`bun x <tool>\` / \`uvx <tool>\`.`
  })

  // 审批请求回环到宿主；拒绝原因在当前轮次内以用户消息回注模型
  ctx.on('approval/request', async (req) => {
    if (req.signal?.aborted) return 'cancelled'
    if (!link.connected) return 'rejected'
    try {
      const { outcome, rejectionReason } = await link.request(
        'approval/ask',
        {
          sessionId: req.agent.id,
          sessionEventSeq: req.agent.session.snapshotEvents().at(-1)!.seq,
          toolName: req.toolName,
          callId: req.callId,
          args: correlateCallArguments(req),
          reason: req.reason
        },
        req.signal
      )
      if (req.signal?.aborted) return 'cancelled'
      if (outcome === 'rejected' && rejectionReason) {
        try {
          req.agent.inject(
            createUserMessage({
              content: [{ type: 'text', text: `Tool approval feedback for "${req.toolName}":\n${rejectionReason}` }],
              source: { kind: 'user' }
            })
          )
        } catch (error) {
          console.error('[dsh-bridge] failed to deliver tool rejection feedback:', error)
        }
      }
      return outcome
    } catch {
      // 故障关闭：宿主断连（或错误响应）拒绝该调用
      return req.signal?.aborted ? 'cancelled' : 'rejected'
    }
  })
}

/** dsh 无"持久会话缺失"错误码；循环抛出 `session "<id>" not found`。 */
function isMissingSessionError(error: unknown): boolean {
  if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return true
  return /\bnot found\b/i.test(error instanceof Error ? error.message : String(error))
}

/** 附上被询问调用的参数：最新且 callId 匹配的 `tool/call`。 */
function correlateCallArguments(req: ApprovalRequest): unknown {
  if (req.callId === undefined) return undefined
  const events = req.agent.session.snapshotEvents()
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]
    if (event.type !== 'tool/call' || event.data.callId !== req.callId) continue
    try {
      return JSON.parse(event.data.arguments)
    } catch {
      return undefined
    }
  }
  return undefined
}

/** 将 plan 审阅问题与最新的匹配持久工具调用关联（callId + 最末事件序号）。 */
function correlatePlanReviewCall(
  request: AskUserQuestionRequest
): Pick<BridgePluginRequestMap['question/ask']['params'], 'callId' | 'sessionEventSeq'> {
  const review = request.questions.length === 1 ? request.questions[0] : undefined
  const plan = review?.intent?.kind === 'plan-review' ? review.detail : undefined
  if (!request.agent || typeof plan !== 'string') {
    throw new UserQuestionError('only an agent plan review can cross the bridge', 'UNSUPPORTED_QUESTION')
  }

  const events = request.agent.session.snapshotEvents()
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]
    if (event.type !== 'tool/call' || event.data.name !== 'exit_plan_mode') continue
    try {
      const args = JSON.parse(event.data.arguments) as { plan?: unknown } | null
      if (args?.plan === plan) return { callId: event.data.callId, sessionEventSeq: event.seq }
    } catch {
      continue
    }
  }
  throw new UserQuestionError('the current exit_plan_mode call could not be correlated', 'CALL_NOT_FOUND')
}
