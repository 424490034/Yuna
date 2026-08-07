// info Agent 自治工具 MCP Server
// info 提供三个自治工具: cron(定时任务)/notify(通知)/config(配置管理)
// info Agent 可在对话中自主管理定时任务、发送通知、查看/更新自身配置

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';

// info 自治工具名常量(对齐参考实现的命名规范)
export const CRON_TOOL_NAME = 'cron';
export const NOTIFY_TOOL_NAME = 'notify';
export const CONFIG_TOOL_NAME = 'config';

// info 自治工具名集合
export const AGENT_TOOL_NAMES = [CRON_TOOL_NAME, NOTIFY_TOOL_NAME, CONFIG_TOOL_NAME] as const;

// info Agent 上下文(每个会话独立构造,标识当前 Agent 身份)
export interface AgentToolContext {
  // info Agent ID(用于查询配置和关联定时任务)
  agentId: string;
  // info 工作目录(用于任务执行环境)
  workspacePath?: string;
  // info 来源渠道 ID(用于 notify 默认投递目标)
  sourceChannelId?: string;
}

// info 解析时长字符串为分钟(支持 '30m'/'2h'/'1h30m' 格式)
export function parseDurationToMinutes(duration: string): number {
  let totalMinutes = 0;
  // info 匹配小时部分
  const hourMatch = duration.match(/(\d+)\s*h/i);
  // info 匹配分钟部分
  const minMatch = duration.match(/(\d+)\s*m/i);

  if (hourMatch) totalMinutes += parseInt(hourMatch[1], 10) * 60;
  if (minMatch) totalMinutes += parseInt(minMatch[1], 10);

  // info 纯数字视为分钟
  if (totalMinutes === 0) {
    const raw = parseInt(duration, 10);
    if (!isNaN(raw) && raw > 0) return raw;
    throw new Error(`无效的时长格式: "${duration}". 请使用 '30m'/'2h'/'1h30m' 形式`);
  }

  return totalMinutes;
}

// info 动态加载 Gateway 管理器(避免硬依赖,测试环境可 mock)
async function getGatewayManager(): Promise<{
  rpc: (method: string, params?: unknown, timeoutMs?: number) => Promise<unknown>;
} | null> {
  try {
    const mod = await import('../../../../nodeServer/server/openclaw/instance');
    return (mod as { getGatewayManager: () => unknown }).getGatewayManager() as {
      rpc: (method: string, params?: unknown, timeoutMs?: number) => Promise<unknown>;
    };
  } catch (error) {
    aiLogger.warn('[AgentTools] Gateway 管理器不可用', { error: String(error) });
    return null;
  }
}

// info 动态加载 IPC 广播函数(避免 Electron 依赖,测试环境可 mock)
async function getBroadcastFn(): Promise<((channel: string, ...args: unknown[]) => void) | null> {
  try {
    const mod = await import('../../../../nodeServer/utils/ipcBroadcast');
    return (mod as unknown as { broadcastToAllWindows: (channel: string, ...args: unknown[]) => void }).broadcastToAllWindows;
  } catch (error) {
    aiLogger.warn('[AgentTools] IPC 广播不可用', { error: String(error) });
    return null;
  }
}

// info 动态加载 Agent 数据服务(避免数据库依赖,测试环境可 mock)
async function getAgentDataService(): Promise<{
  getAgent: (id: string) => unknown;
  updateAgent: (id: string, data: Record<string, unknown>) => unknown;
} | null> {
  try {
    const mod = await import('../../../../../data/services/AgentService');
    return (mod as { agentDataService: unknown }).agentDataService as {
      getAgent: (id: string) => unknown;
      updateAgent: (id: string, data: Record<string, unknown>) => unknown;
    };
  } catch (error) {
    aiLogger.warn('[AgentTools] Agent 数据服务不可用', { error: String(error) });
    return null;
  }
}

// info 动态加载渠道数据服务(避免数据库依赖,测试环境可 mock)
async function getChannelService(): Promise<{
  getChannel: (id: string) => unknown;
  listChannels: (filters?: { agentId?: string; type?: string }) => unknown[];
  createChannel: (data: Record<string, unknown>) => unknown;
  updateChannel: (id: string, updates: Record<string, unknown>) => unknown;
  deleteChannel: (id: string) => unknown;
} | null> {
  try {
    const mod = await import('../../../../../data/services/AgentChannelService');
    return (mod as { agentChannelService: unknown }).agentChannelService as {
      getChannel: (id: string) => unknown;
      listChannels: (filters?: { agentId?: string; type?: string }) => unknown[];
      createChannel: (data: Record<string, unknown>) => unknown;
      updateChannel: (id: string, updates: Record<string, unknown>) => unknown;
      deleteChannel: (id: string) => unknown;
    };
  } catch (error) {
    aiLogger.warn('[AgentTools] 渠道数据服务不可用', { error: String(error) });
    return null;
  }
}

// info 动态加载渠道业务编排服务(避免数据库依赖,测试环境可 mock)
// info 负责校验配置、写入数据库、调用适配器同步连接、失败时回滚
async function getChannelWorkflowService(): Promise<{
  createChannel: (data: Record<string, unknown>) => Promise<unknown>;
  updateChannel: (id: string, updates: Record<string, unknown>) => Promise<unknown>;
  deleteChannel: (id: string) => Promise<void>;
} | null> {
  try {
    const mod = await import('../../../../../data/services/AgentChannelWorkflowService');
    return (mod as { agentChannelWorkflowService: unknown }).agentChannelWorkflowService as {
      createChannel: (data: Record<string, unknown>) => Promise<unknown>;
      updateChannel: (id: string, updates: Record<string, unknown>) => Promise<unknown>;
      deleteChannel: (id: string) => Promise<void>;
    };
  } catch (error) {
    aiLogger.warn('[AgentTools] 渠道业务编排服务不可用', { error: String(error) });
    return null;
  }
}

// info 动态加载渠道适配器注册表(用于 reconnect 操作触发重连)
async function getChannelAdapterRegistry(): Promise<{
  startChannel: (config: Record<string, unknown>) => Promise<void>;
  stopChannel: (channelType: string, accountId: string) => Promise<void>;
} | null> {
  try {
    const mod = await import('../../../../nodeServer/server/channels/ChannelAdapterRegistry');
    return (mod as { channelAdapterRegistry: unknown }).channelAdapterRegistry as {
      startChannel: (config: Record<string, unknown>) => Promise<void>;
      stopChannel: (channelType: string, accountId: string) => Promise<void>;
    };
  } catch (error) {
    aiLogger.warn('[AgentTools] 渠道适配器注册表不可用', { error: String(error) });
    return null;
  }
}

// info cron 工具的输入 schema
const cronInputSchema = {
  action: z
    .enum(['add', 'list', 'remove'])
    .describe('操作类型: add=创建定时任务, list=列出全部任务, remove=删除任务'),
  name: z
    .string()
    .optional()
    .describe('任务名称(action=add 时必填)'),
  message: z
    .string()
    .optional()
    .describe('任务执行时发送的消息/指令(action=add 时必填)'),
  cron: z
    .string()
    .optional()
    .describe("Cron 表达式,如 '0 9 * * 1-5' 表示工作日 9 点(action=add 时与 every/at 三选一)"),
  every: z
    .string()
    .optional()
    .describe("间隔时长,如 '30m'/'2h'/'24h'(action=add 时与 cron/at 三选一)"),
  at: z
    .string()
    .optional()
    .describe("一次性任务的执行时间(RFC3339 格式,如 '2024-01-15T14:30:00+08:00')"),
  id: z
    .string()
    .optional()
    .describe('任务 ID(action=remove 时必填)'),
};

// info notify 工具的输入 schema
const notifyInputSchema = {
  message: z
    .string()
    .optional()
    .describe('通知消息内容(与 file_path 至少提供一项)'),
  level: z
    .enum(['info', 'warn', 'error'])
    .optional()
    .describe('通知级别(默认 info)'),
};

// info config 工具的输入 schema
// info 支持 status/rename/get/set 通用配置操作
// info 支持 add_channel/update_channel/remove_channel/reconnect_channel 通道管理
// info 支持 complete_bootstrap/reset_bootstrap 首次启动引导管理
const configInputSchema = {
  action: z
    .enum([
      'status',
      'rename',
      'get',
      'set',
      'add_channel',
      'update_channel',
      'remove_channel',
      'reconnect_channel',
      'complete_bootstrap',
      'reset_bootstrap',
    ])
    .describe(
      '操作类型: status=查看配置, rename=改名, get/set=读写配置项, ' +
        'add_channel/update_channel/remove_channel/reconnect_channel=通道管理, ' +
        'complete_bootstrap/reset_bootstrap=首次启动引导管理',
    ),
  name: z
    .string()
    .optional()
    .describe(
      "rename 时为新名称; add_channel 时为渠道人类可读名称; get/set 时为配置键名(支持点号分隔,如 'permissionMode')",
    ),
  value: z
    .string()
    .optional()
    .describe("set 操作的配置值(字符串形式,JSON 解析后写入 configuration)"),
  // info 通道管理相关参数
  type: z
    .enum(['telegram', 'feishu', 'qq', 'wechat', 'discord', 'slack'])
    .optional()
    .describe('add_channel 时的渠道适配器类型'),
  channel_id: z
    .string()
    .optional()
    .describe('update_channel/remove_channel/reconnect_channel 操作的目标渠道 ID'),
  config: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('add_channel 必填/update_channel 可选的渠道适配器配置'),
  enabled: z
    .boolean()
    .optional()
    .describe('add_channel/update_channel 是否启用渠道(默认 true)'),
};

// info 构建 cron 工具的调度配置
export function buildCronSchedule(
  args: { cron?: string; every?: string; at?: string },
): { kind: string; expr?: string; everyMs?: number; at?: string } {
  const { cron: cronExpr, every, at } = args;
  // info 统计提供的调度字段数量,只能三选一
  const scheduleCount = [cronExpr, every, at].filter(Boolean).length;
  if (scheduleCount === 0) {
    throw new Error("必须提供 'cron'、'every' 或 'at' 之一");
  }
  if (scheduleCount > 1) {
    throw new Error("'cron'、'every'、'at' 只能三选一");
  }

  // info cron 表达式
  if (cronExpr) {
    return { kind: 'cron', expr: cronExpr };
  }
  // info 间隔时长
  if (every) {
    const minutes = parseDurationToMinutes(every);
    return { kind: 'interval', everyMs: minutes * 60_000 };
  }
  // info 一次性任务
  const date = new Date(at as string);
  if (isNaN(date.getTime())) {
    throw new Error(`无效的时间戳: "${at}"`);
  }
  return { kind: 'once', at: (at as string) };
}

// info 处理 cron 工具调用
export async function handleCronAction(
  context: AgentToolContext,
  args: {
    action: 'add' | 'list' | 'remove';
    name?: string;
    message?: string;
    cron?: string;
    every?: string;
    at?: string;
    id?: string;
  },
): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  const manager = await getGatewayManager();
  if (!manager) {
    return {
      content: [{ type: 'text', text: '错误: Gateway 管理器不可用,无法执行 cron 操作' }],
    };
  }

  switch (args.action) {
    case 'add': {
      // info 参数校验
      if (!args.name?.trim()) {
        return { content: [{ type: 'text', text: "错误: 'add' 操作需要提供 name 参数" }] };
      }
      if (!args.message?.trim()) {
        return { content: [{ type: 'text', text: "错误: 'add' 操作需要提供 message 参数" }] };
      }
      // info 构建调度配置
      let schedule: { kind: string; expr?: string; everyMs?: number; at?: string };
      try {
        schedule = buildCronSchedule({
          cron: args.cron,
          every: args.every,
          at: args.at,
        });
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: `错误: ${error instanceof Error ? error.message : String(error)}`,
          }],
        };
      }
      // info 调用 Gateway RPC 创建任务
      try {
        const result = await manager.rpc('cron.add', {
          name: args.name.trim(),
          schedule,
          payload: { kind: 'agentTurn', message: args.message.trim() },
          enabled: true,
          agentId: context.agentId,
          sessionTarget: 'isolated',
        });
        aiLogger.info('[AgentTools] cron 任务已创建', {
          agentId: context.agentId,
          name: args.name,
        });
        return {
          content: [{
            type: 'text',
            text: `任务已创建:\n${JSON.stringify(result, null, 2)}`,
          }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: `创建任务失败: ${error instanceof Error ? error.message : String(error)}`,
          }],
        };
      }
    }

    case 'list': {
      // info 调用 Gateway RPC 列出任务
      try {
        const result = await manager.rpc('cron.list', { includeDisabled: true });
        const data = result as { jobs?: unknown[] };
        const jobs = data?.jobs ?? [];
        if (jobs.length === 0) {
          return { content: [{ type: 'text', text: '当前没有定时任务' }] };
        }
        return {
          content: [{
            type: 'text',
            text: `找到 ${jobs.length} 个任务:\n${JSON.stringify(jobs, null, 2)}`,
          }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: `列出任务失败: ${error instanceof Error ? error.message : String(error)}`,
          }],
        };
      }
    }

    case 'remove': {
      // info 参数校验
      if (!args.id?.trim()) {
        return { content: [{ type: 'text', text: "错误: 'remove' 操作需要提供 id 参数" }] };
      }
      // info 调用 Gateway RPC 删除任务
      try {
        await manager.rpc('cron.remove', { id: args.id.trim() });
        aiLogger.info('[AgentTools] cron 任务已删除', {
          agentId: context.agentId,
          id: args.id,
        });
        return {
          content: [{ type: 'text', text: `任务 "${args.id}" 已删除` }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: `删除任务失败: ${error instanceof Error ? error.message : String(error)}`,
          }],
        };
      }
    }

    default:
      return {
        content: [{
          type: 'text',
          text: `未知操作: ${args.action},应为 add/list/remove`,
        }],
      };
  }
}

// info 处理 notify 工具调用
export async function handleNotifyAction(
  context: AgentToolContext,
  args: { message?: string; level?: 'info' | 'warn' | 'error' },
): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  const message = args.message?.trim();
  if (!message) {
    return {
      content: [{ type: 'text', text: "错误: 需要提供 'message' 参数" }],
    };
  }

  const level = args.level ?? 'info';
  const broadcast = await getBroadcastFn();

  if (broadcast) {
    // info 通过 IPC 广播到所有渲染窗口
    try {
      broadcast('agent:notification', {
        agentId: context.agentId,
        message,
        level,
        timestamp: Date.now(),
      });
      aiLogger.info('[AgentTools] 通知已发送', {
        agentId: context.agentId,
        level,
      });
      return {
        content: [{ type: 'text', text: `通知已发送(level=${level}): ${message}` }],
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: `发送通知失败: ${error instanceof Error ? error.message : String(error)}`,
        }],
      };
    }
  }

  // info 广播不可用时仅记录日志
  aiLogger.info('[AgentTools] IPC 广播不可用,仅记录通知', {
    agentId: context.agentId,
    level,
    message,
  });
  return {
    content: [{
      type: 'text',
      text: `通知已记录(广播不可用,level=${level}): ${message}`,
    }],
  };
}

// info 工具调用统一返回内容类型
type ToolContent = { content: Array<{ type: 'text'; text: string }> };

// info 读取 Agent 记录的统一类型
interface AgentRecord {
  id: string;
  name?: string;
  model?: string | null;
  planModel?: string | null;
  smallModel?: string | null;
  instructions?: string | null;
  configuration?: Record<string, unknown>;
}

// info 渠道记录的统一类型(仅含通道管理所需字段)
interface ChannelRecord {
  id: string;
  type: string;
  name: string;
  agentId?: string | null;
  config: Record<string, unknown>;
  isActive: boolean;
}

// info 处理 config 工具的 status 操作
async function handleConfigStatus(
  context: AgentToolContext,
  service: NonNullable<Awaited<ReturnType<typeof getAgentDataService>>>,
): Promise<ToolContent> {
  // info 查询当前 Agent 配置
  const agent = (await service.getAgent(context.agentId)) as AgentRecord | undefined;
  if (!agent) {
    return {
      content: [{ type: 'text', text: `错误: Agent 不存在: ${context.agentId}` }],
    };
  }
  // info 附带渠道列表(若渠道服务可用)
  let channelsSummary: Array<{ id: string; type: string; name: string; enabled: boolean }> = [];
  const channelService = await getChannelService();
  if (channelService) {
    try {
      const channels = (await channelService.listChannels({ agentId: context.agentId })) as ChannelRecord[];
      channelsSummary = channels.map((c) => ({
        id: c.id,
        type: c.type,
        name: c.name,
        enabled: c.isActive,
      }));
    } catch (error) {
      aiLogger.warn('[AgentTools] 查询 Agent 渠道列表失败', {
        agentId: context.agentId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const summary = {
    agentId: agent.id,
    name: agent.name,
    model: agent.model,
    planModel: agent.planModel,
    smallModel: agent.smallModel,
    permissionMode: (agent.configuration?.permissionMode as string) ?? 'plan',
    bootstrapCompleted: (agent.configuration?.bootstrap_completed as boolean) ?? false,
    channels: channelsSummary,
  };
  aiLogger.info('[AgentTools] config status 已查询', { agentId: context.agentId });
  return {
    content: [{
      type: 'text',
      text: `当前 Agent 配置:\n${JSON.stringify(summary, null, 2)}`,
    }],
  };
}

// info 处理 config 工具的 get 操作(读取 configuration 中的指定键)
async function handleConfigGet(
  context: AgentToolContext,
  service: NonNullable<Awaited<ReturnType<typeof getAgentDataService>>>,
  key?: string,
): Promise<ToolContent> {
  if (!key?.trim()) {
    return {
      content: [{ type: 'text', text: "错误: 'get' 操作需要提供 name 参数(配置键名)" }],
    };
  }
  const agent = (await service.getAgent(context.agentId)) as AgentRecord | undefined;
  if (!agent) {
    return {
      content: [{ type: 'text', text: `错误: Agent 不存在: ${context.agentId}` }],
    };
  }
  const configuration = agent.configuration ?? {};
  const value = configuration[key.trim()];
  return {
    content: [{
      type: 'text',
      text: `${key.trim()} = ${JSON.stringify(value, null, 2)}`,
    }],
  };
}

// info 处理 config 工具的 set 操作(写入 configuration 中的指定键)
async function handleConfigSet(
  context: AgentToolContext,
  service: NonNullable<Awaited<ReturnType<typeof getAgentDataService>>>,
  key?: string,
  rawValue?: string,
): Promise<ToolContent> {
  if (!key?.trim()) {
    return {
      content: [{ type: 'text', text: "错误: 'set' 操作需要提供 name 参数(配置键名)" }],
    };
  }
  if (rawValue === undefined) {
    return {
      content: [{ type: 'text', text: "错误: 'set' 操作需要提供 value 参数" }],
    };
  }
  // info 尝试 JSON 解析 value,失败则作为原始字符串
  let parsedValue: unknown = rawValue;
  try {
    parsedValue = JSON.parse(rawValue);
  } catch {
    // info 非 JSON 字符串,保留原始文本
  }
  const agent = (await service.getAgent(context.agentId)) as AgentRecord | undefined;
  if (!agent) {
    return {
      content: [{ type: 'text', text: `错误: Agent 不存在: ${context.agentId}` }],
    };
  }
  const configuration = agent.configuration ?? {};
  configuration[key.trim()] = parsedValue;
  try {
    await service.updateAgent(context.agentId, { configuration });
    aiLogger.info('[AgentTools] config set 已更新', {
      agentId: context.agentId,
      key: key.trim(),
    });
    return {
      content: [{
        type: 'text',
        text: `配置已更新: ${key.trim()} = ${JSON.stringify(parsedValue)}`,
      }],
    };
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `更新配置失败: ${error instanceof Error ? error.message : String(error)}`,
      }],
    };
  }
}

// info 处理 config 工具的 add_channel 操作
async function handleConfigAddChannel(
  context: AgentToolContext,
  args: {
    type?: 'telegram' | 'feishu' | 'qq' | 'wechat' | 'discord' | 'slack';
    name?: string;
    config?: Record<string, unknown>;
    enabled?: boolean;
  },
): Promise<ToolContent> {
  if (!args.type) {
    return {
      content: [{ type: 'text', text: "错误: 'add_channel' 操作需要提供 type 参数" }],
    };
  }
  if (!args.name?.trim()) {
    return {
      content: [{ type: 'text', text: "错误: 'add_channel' 操作需要提供 name 参数" }],
    };
  }
  if (!args.config || Object.keys(args.config).length === 0) {
    return {
      content: [{ type: 'text', text: "错误: 'add_channel' 操作需要提供 config 参数" }],
    };
  }
  const workflow = await getChannelWorkflowService();
  if (!workflow) {
    return {
      content: [{ type: 'text', text: '错误: 渠道业务编排服务不可用' }],
    };
  }
  try {
    const newChannel = await workflow.createChannel({
      type: args.type,
      name: args.name.trim(),
      agentId: context.agentId,
      config: args.config,
      isActive: args.enabled ?? true,
    }) as ChannelRecord;
    aiLogger.info('[AgentTools] 渠道已创建', {
      agentId: context.agentId,
      channelId: newChannel.id,
      type: args.type,
    });
    return {
      content: [{
        type: 'text',
        text: `渠道已创建并激活:\n${JSON.stringify({
          id: newChannel.id,
          type: args.type,
          name: args.name,
          enabled: newChannel.isActive,
        }, null, 2)}`,
      }],
    };
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `创建渠道失败: ${error instanceof Error ? error.message : String(error)}`,
      }],
    };
  }
}

// info 处理 config 工具的 update_channel 操作
async function handleConfigUpdateChannel(
  context: AgentToolContext,
  args: {
    channel_id?: string;
    name?: string;
    config?: Record<string, unknown>;
    enabled?: boolean;
  },
): Promise<ToolContent> {
  if (!args.channel_id?.trim()) {
    return {
      content: [{ type: 'text', text: "错误: 'update_channel' 操作需要提供 channel_id 参数" }],
    };
  }
  const channelId = args.channel_id.trim();
  const channelService = await getChannelService();
  if (!channelService) {
    return {
      content: [{ type: 'text', text: '错误: 渠道数据服务不可用' }],
    };
  }
  // info 校验渠道归属当前 Agent
  const existing = (await channelService.getChannel(channelId)) as ChannelRecord | undefined;
  if (!existing) {
    return {
      content: [{ type: 'text', text: `错误: 渠道不存在: ${channelId}` }],
    };
  }
  if (existing.agentId !== context.agentId) {
    return {
      content: [{ type: 'text', text: `错误: 渠道不存在: ${channelId}` }],
    };
  }
  const updates: Record<string, unknown> = {};
  if (args.name !== undefined) updates.name = args.name;
  if (args.enabled !== undefined) updates.isActive = args.enabled;
  if (args.config !== undefined) {
    updates.config = { ...existing.config, ...args.config };
  }
  const workflow = await getChannelWorkflowService();
  if (!workflow) {
    return {
      content: [{ type: 'text', text: '错误: 渠道业务编排服务不可用' }],
    };
  }
  try {
    await workflow.updateChannel(channelId, updates);
    aiLogger.info('[AgentTools] 渠道已更新', {
      agentId: context.agentId,
      channelId,
    });
    return {
      content: [{ type: 'text', text: `渠道 "${channelId}" 已更新并重载` }],
    };
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `更新渠道失败: ${error instanceof Error ? error.message : String(error)}`,
      }],
    };
  }
}

// info 处理 config 工具的 remove_channel 操作
async function handleConfigRemoveChannel(
  context: AgentToolContext,
  channelIdRaw?: string,
): Promise<ToolContent> {
  if (!channelIdRaw?.trim()) {
    return {
      content: [{ type: 'text', text: "错误: 'remove_channel' 操作需要提供 channel_id 参数" }],
    };
  }
  const channelId = channelIdRaw.trim();
  const channelService = await getChannelService();
  if (!channelService) {
    return {
      content: [{ type: 'text', text: '错误: 渠道数据服务不可用' }],
    };
  }
  const existing = (await channelService.getChannel(channelId)) as ChannelRecord | undefined;
  if (!existing) {
    return {
      content: [{ type: 'text', text: `错误: 渠道不存在: ${channelId}` }],
    };
  }
  if (existing.agentId !== context.agentId) {
    return {
      content: [{ type: 'text', text: `错误: 渠道不存在: ${channelId}` }],
    };
  }
  const workflow = await getChannelWorkflowService();
  if (!workflow) {
    return {
      content: [{ type: 'text', text: '错误: 渠道业务编排服务不可用' }],
    };
  }
  try {
    await workflow.deleteChannel(channelId);
    aiLogger.info('[AgentTools] 渠道已删除', {
      agentId: context.agentId,
      channelId,
      type: existing.type,
    });
    return {
      content: [{ type: 'text', text: `渠道 "${channelId}" (${existing.name}) 已移除` }],
    };
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `删除渠道失败: ${error instanceof Error ? error.message : String(error)}`,
      }],
    };
  }
}

// info 处理 config 工具的 reconnect_channel 操作
// info 通过停止旧连接并启动新连接触发重连
async function handleConfigReconnectChannel(
  context: AgentToolContext,
  channelIdRaw?: string,
): Promise<ToolContent> {
  if (!channelIdRaw?.trim()) {
    return {
      content: [{ type: 'text', text: "错误: 'reconnect_channel' 操作需要提供 channel_id 参数" }],
    };
  }
  const channelId = channelIdRaw.trim();
  const channelService = await getChannelService();
  if (!channelService) {
    return {
      content: [{ type: 'text', text: '错误: 渠道数据服务不可用' }],
    };
  }
  const existing = (await channelService.getChannel(channelId)) as ChannelRecord | undefined;
  if (!existing) {
    return {
      content: [{ type: 'text', text: `错误: 渠道不存在: ${channelId}` }],
    };
  }
  if (existing.agentId !== context.agentId) {
    return {
      content: [{ type: 'text', text: `错误: 渠道不存在: ${channelId}` }],
    };
  }
  const registry = await getChannelAdapterRegistry();
  if (!registry) {
    return {
      content: [{ type: 'text', text: '错误: 渠道适配器注册表不可用' }],
    };
  }
  try {
    // info 从配置中提取 accountId 用于停止旧连接
    const accountId = (existing.config.accountId as string) ?? existing.id;
    await registry.stopChannel(existing.type, accountId);
    await registry.startChannel({
      ...existing.config,
      agentId: existing.agentId ?? undefined,
      name: existing.name,
      enabled: true,
    });
    aiLogger.info('[AgentTools] 渠道已重连', {
      agentId: context.agentId,
      channelId,
    });
    return {
      content: [{ type: 'text', text: `渠道 "${channelId}" 已重连` }],
    };
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `重连渠道失败: ${error instanceof Error ? error.message : String(error)}`,
      }],
    };
  }
}

// info 处理 config 工具的 complete_bootstrap 操作
// info 设置 configuration.bootstrap_completed = true,标记首次启动引导完成
async function handleConfigCompleteBootstrap(
  context: AgentToolContext,
  service: NonNullable<Awaited<ReturnType<typeof getAgentDataService>>>,
): Promise<ToolContent> {
  const agent = (await service.getAgent(context.agentId)) as AgentRecord | undefined;
  if (!agent) {
    return {
      content: [{ type: 'text', text: `错误: Agent 不存在: ${context.agentId}` }],
    };
  }
  const configuration = agent.configuration ?? {};
  configuration.bootstrap_completed = true;
  try {
    await service.updateAgent(context.agentId, { configuration });
    aiLogger.info('[AgentTools] bootstrap 已标记完成', { agentId: context.agentId });
    return {
      content: [{ type: 'text', text: '首次启动引导已标记完成' }],
    };
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `标记完成失败: ${error instanceof Error ? error.message : String(error)}`,
      }],
    };
  }
}

// info 处理 config 工具的 reset_bootstrap 操作
// info 清除 configuration.bootstrap_completed 标记,下次会话将重新运行引导
async function handleConfigResetBootstrap(
  context: AgentToolContext,
  service: NonNullable<Awaited<ReturnType<typeof getAgentDataService>>>,
): Promise<ToolContent> {
  const agent = (await service.getAgent(context.agentId)) as AgentRecord | undefined;
  if (!agent) {
    return {
      content: [{ type: 'text', text: `错误: Agent 不存在: ${context.agentId}` }],
    };
  }
  const configuration = agent.configuration ?? {};
  configuration.bootstrap_completed = false;
  try {
    await service.updateAgent(context.agentId, { configuration });
    aiLogger.info('[AgentTools] bootstrap 已重置', { agentId: context.agentId });
    return {
      content: [{ type: 'text', text: '首次启动引导已重置,下次会话将重新运行引导' }],
    };
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `重置失败: ${error instanceof Error ? error.message : String(error)}`,
      }],
    };
  }
}

// info 处理 config 工具调用
// info 支持 status/rename/get/set/add_channel/update_channel/remove_channel/reconnect_channel/complete_bootstrap/reset_bootstrap
export async function handleConfigAction(
  context: AgentToolContext,
  args: {
    action:
      | 'status'
      | 'rename'
      | 'get'
      | 'set'
      | 'add_channel'
      | 'update_channel'
      | 'remove_channel'
      | 'reconnect_channel'
      | 'complete_bootstrap'
      | 'reset_bootstrap';
    name?: string;
    value?: string;
    type?: 'telegram' | 'feishu' | 'qq' | 'wechat' | 'discord' | 'slack';
    channel_id?: string;
    config?: Record<string, unknown>;
    enabled?: boolean;
  },
): Promise<ToolContent> {
  const service = await getAgentDataService();
  if (!service) {
    return {
      content: [{ type: 'text', text: '错误: Agent 数据服务不可用' }],
    };
  }

  switch (args.action) {
    case 'status': {
      return handleConfigStatus(context, service);
    }

    case 'get': {
      return handleConfigGet(context, service, args.name);
    }

    case 'set': {
      return handleConfigSet(context, service, args.name, args.value);
    }

    case 'rename': {
      // info 参数校验
      const newName = args.name?.trim();
      if (!newName) {
        return {
          content: [{ type: 'text', text: "错误: 'rename' 操作需要提供 name 参数" }],
        };
      }
      // info 更新 Agent 名称
      try {
        await service.updateAgent(context.agentId, { name: newName });
        aiLogger.info('[AgentTools] Agent 已重命名', {
          agentId: context.agentId,
          newName,
        });
        return {
          content: [{ type: 'text', text: `Agent 已重命名为 "${newName}"` }],
        };
      } catch (error) {
        return {
          content: [{
            type: 'text',
            text: `重命名失败: ${error instanceof Error ? error.message : String(error)}`,
          }],
        };
      }
    }

    case 'add_channel': {
      return handleConfigAddChannel(context, {
        type: args.type,
        name: args.name,
        config: args.config,
        enabled: args.enabled,
      });
    }

    case 'update_channel': {
      return handleConfigUpdateChannel(context, {
        channel_id: args.channel_id,
        name: args.name,
        config: args.config,
        enabled: args.enabled,
      });
    }

    case 'remove_channel': {
      return handleConfigRemoveChannel(context, args.channel_id);
    }

    case 'reconnect_channel': {
      return handleConfigReconnectChannel(context, args.channel_id);
    }

    case 'complete_bootstrap': {
      return handleConfigCompleteBootstrap(context, service);
    }

    case 'reset_bootstrap': {
      return handleConfigResetBootstrap(context, service);
    }

    default:
      return {
        content: [{
          type: 'text',
          text: `未知操作: ${args.action as string},应为 status/rename/get/set/add_channel/update_channel/remove_channel/reconnect_channel/complete_bootstrap/reset_bootstrap`,
        }],
      };
  }
}

// info 创建 Agent 自治工具 MCP Server
// info 每个会话独立构造,绑定当前 Agent 上下文
export async function createAgentToolsServer(context: AgentToolContext): Promise<McpServer> {
  const server = new McpServer(
    { name: 'agent-tools', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 注册 cron 工具
  server.registerTool(
    CRON_TOOL_NAME,
    {
      description:
        '管理定时任务。使用 action=add 创建周期或一次性任务,list 查看全部任务,remove 删除任务。' +
        'add 时需提供 name/message 和 cron/every/at 之一(cron 表达式/间隔时长/一次性时间戳)。',
      inputSchema: cronInputSchema,
    },
    async (args) => handleCronAction(context, args),
  );

  // info 注册 notify 工具
  server.registerTool(
    NOTIFY_TOOL_NAME,
    {
      description:
        '向用户发送通知消息。提供 message 内容和可选的 level(info/warn/error)。' +
        '通知会通过 IPC 广播到所有渲染窗口显示给用户。',
      inputSchema: notifyInputSchema,
    },
    async (args) => handleNotifyAction(context, args),
  );

  // info 注册 config 工具
  server.registerTool(
    CONFIG_TOOL_NAME,
    {
      description:
        '查看和管理自身 Agent 配置与渠道。支持操作:\n' +
        '- status: 查看当前配置(模型/权限模式/渠道列表/bootstrap 状态)\n' +
        '- rename: 修改显示名称\n' +
        '- get/set: 读写 configuration 中的指定键\n' +
        '- add_channel/update_channel/remove_channel/reconnect_channel: 管理 IM 渠道连接\n' +
        '- complete_bootstrap/reset_bootstrap: 标记完成或重置首次启动引导',
      inputSchema: configInputSchema,
    },
    async (args) => handleConfigAction(context, args),
  );

  return server;
}

// info 构建自治工具使用指导段落
// info 由 PromptBuilder 在 availableTools 包含自治工具时注入
export function buildAgentToolsGuidance(): string {
  return `## 自治工具使用指导

你可以使用以下自治工具自主管理任务、配置和渠道:

- \`cron\`: 定时任务管理。使用 action=add 创建周期性任务(如每日报告、定期检查),action=list 查看现有任务,action=remove 删除任务。需要调度配置:cron 表达式(如 '0 9 * * 1-5')、间隔时长(如 '30m'/'2h')或一次性时间戳(如 '2024-01-15T14:30:00+08:00')。
- \`notify\`: 发送通知给用户。当任务完成、需要用户关注或报告状态时使用,提供 message 和可选 level(info/warn/error)。
- \`config\`: 查看和管理自身配置与渠道。支持的操作:
  - \`status\`: 查看当前配置(模型/权限模式/渠道列表/bootstrap 状态)
  - \`rename\`: 修改显示名称
  - \`get\`/\`set\`: 读写 configuration 中的指定键(如 \`config set name=permissionMode value="bypassPermissions"\`)
  - \`add_channel\`/\`update_channel\`/\`remove_channel\`/\`reconnect_channel\`: 管理 IM 渠道连接(telegram/feishu/qq/wechat/discord/slack)
  - \`complete_bootstrap\`/\`reset_bootstrap\`: 标记完成或重置首次启动引导

使用原则:
- 长时间运行的任务使用 cron 调度,避免阻塞当前对话
- 重要状态变更(任务完成、错误发生)通过 notify 通知用户
- 配置查询优先使用 config status,避免手动猜测配置
- 渠道管理操作(增删改重连)仅作用于当前 Agent 名下的渠道
- 首次启动引导完成后调用 complete_bootstrap,避免每次会话重复引导`;
}
