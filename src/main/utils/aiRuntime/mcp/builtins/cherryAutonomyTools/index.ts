// info Agent 自主工具 MCP Server
// info 提供扁平化的定时任务/通知/配置工具,让 Agent 能自主调度和读写配置
// info 工具命名采用动词后缀(cron_create/cron_list/...),便于 Agent 直接识别操作意图
// info 复用 yuan-platform 的 Gateway RPC、IPC 广播、Agent 数据服务等已有基础设施

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';

// info 工具名常量(扁平化命名,便于 Agent 识别操作意图)
export const CRON_CREATE_TOOL_NAME = 'cron_create';
export const CRON_LIST_TOOL_NAME = 'cron_list';
export const CRON_DELETE_TOOL_NAME = 'cron_delete';
export const CRON_TRIGGER_TOOL_NAME = 'cron_trigger';
export const NOTIFY_TOOL_NAME = 'notify';
export const CONFIG_GET_TOOL_NAME = 'config_get';
export const CONFIG_SET_TOOL_NAME = 'config_set';

// info 自主工具名集合
export const CHERRY_AUTONOMY_TOOL_NAMES = [
  CRON_CREATE_TOOL_NAME,
  CRON_LIST_TOOL_NAME,
  CRON_DELETE_TOOL_NAME,
  CRON_TRIGGER_TOOL_NAME,
  NOTIFY_TOOL_NAME,
  CONFIG_GET_TOOL_NAME,
  CONFIG_SET_TOOL_NAME,
] as const;

// info Agent 上下文(每个会话独立构造,标识当前 Agent 身份)
export interface CherryAutonomyContext {
  // info Agent ID(用于查询配置和关联定时任务)
  agentId: string;
  // info 工作目录(用于任务执行环境)
  workspacePath?: string;
  // info 来源渠道 ID(用于 notify 默认投递目标)
  sourceChannelId?: string;
}

// info 动态加载 Gateway 管理器(避免硬依赖,测试环境可 mock)
async function getGatewayManager(): Promise<{
  rpc: <T = unknown>(method: string, params?: unknown, timeoutMs?: number) => Promise<T>;
} | null> {
  try {
    const mod = await import('../../../../nodeServer/server/openclaw/instance');
    return (mod as { getGatewayManager: () => unknown }).getGatewayManager() as {
      rpc: <T = unknown>(method: string, params?: unknown, timeoutMs?: number) => Promise<T>;
    };
  } catch (error) {
    aiLogger.warn('[CherryAutonomyTools] Gateway 管理器不可用', { error: String(error) });
    return null;
  }
}

// info 动态加载 IPC 广播函数(避免 Electron 依赖,测试环境可 mock)
// info 实际签名:(mainWindow: BrowserWindow | null, channel: string, ...args: unknown[]) => void
async function getBroadcastFn(): Promise<
  ((mainWindow: unknown, channel: string, ...args: unknown[]) => void) | null
> {
  try {
    const mod = await import('../../../../nodeServer/utils/ipcBroadcast');
    return (mod as { broadcastToAllWindows: (mainWindow: unknown, channel: string, ...args: unknown[]) => void })
      .broadcastToAllWindows;
  } catch (error) {
    aiLogger.warn('[CherryAutonomyTools] IPC 广播不可用', { error: String(error) });
    return null;
  }
}

// info Agent 记录类型(仅含本工具所需字段)
interface AgentRecord {
  id: string;
  name?: string;
  configuration?: Record<string, unknown>;
}

// info 动态加载 Agent 数据服务(避免数据库依赖,测试环境可 mock)
async function getAgentDataService(): Promise<{
  getAgent: (id: string) => AgentRecord | undefined;
  updateAgent: (id: string, data: Record<string, unknown>) => void;
} | null> {
  try {
    const mod = await import('../../../../../data/services/AgentService');
    return (mod as { agentDataService: unknown }).agentDataService as {
      getAgent: (id: string) => AgentRecord | undefined;
      updateAgent: (id: string, data: Record<string, unknown>) => void;
    };
  } catch (error) {
    aiLogger.warn('[CherryAutonomyTools] Agent 数据服务不可用', { error: String(error) });
    return null;
  }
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

// info 调度配置类型
interface CronScheduleConfig {
  kind: string;
  expr?: string;
  everyMs?: number;
  at?: string;
}

// info 构建调度配置
// info 三选一:cron 表达式 / every 间隔时长 / at 一次性时间戳
export function buildCronSchedule(args: {
  cron?: string;
  every?: string;
  at?: string;
}): CronScheduleConfig {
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
  return { kind: 'once', at: at as string };
}

// info 工具调用统一返回内容类型
type ToolContent = { content: Array<{ type: 'text'; text: string }> };

// info 错误返回辅助函数
function errorResult(message: string): ToolContent {
  return { content: [{ type: 'text', text: message }] };
}

// info 执行 cron_create 工具
// info 调用 Gateway RPC cron.add 创建定时任务
export async function executeCronCreate(
  context: CherryAutonomyContext,
  args: {
    name: string;
    message: string;
    cron?: string;
    every?: string;
    at?: string;
  },
): Promise<ToolContent> {
  // info 参数校验
  if (!args.name?.trim()) {
    return errorResult("错误: 'name' 参数不能为空");
  }
  if (!args.message?.trim()) {
    return errorResult("错误: 'message' 参数不能为空");
  }

  // info 构建调度配置
  let schedule: CronScheduleConfig;
  try {
    schedule = buildCronSchedule({
      cron: args.cron,
      every: args.every,
      at: args.at,
    });
  } catch (error) {
    return errorResult(`错误: ${error instanceof Error ? error.message : String(error)}`);
  }

  // info 调用 Gateway RPC 创建任务
  const manager = await getGatewayManager();
  if (!manager) {
    return errorResult('错误: Gateway 管理器不可用,无法创建定时任务');
  }

  try {
    const result = await manager.rpc('cron.add', {
      name: args.name.trim(),
      schedule,
      payload: { kind: 'agentTurn', message: args.message.trim() },
      enabled: true,
      agentId: context.agentId,
      sessionTarget: 'isolated',
    });

    aiLogger.info('[CherryAutonomyTools:cron_create] 任务已创建', {
      agentId: context.agentId,
      name: args.name,
    });

    return {
      content: [
        { type: 'text', text: `任务已创建:\n${JSON.stringify(result, null, 2)}` },
      ],
    };
  } catch (error) {
    return errorResult(
      `创建任务失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

// info 执行 cron_list 工具
// info 调用 Gateway RPC cron.list 列出所有定时任务
export async function executeCronList(
  _context: CherryAutonomyContext,
): Promise<ToolContent> {
  const manager = await getGatewayManager();
  if (!manager) {
    return errorResult('错误: Gateway 管理器不可用,无法列出定时任务');
  }

  try {
    const result = await manager.rpc('cron.list', { includeDisabled: true });
    const data = result as { jobs?: unknown[] };
    const jobs = data?.jobs ?? [];

    if (jobs.length === 0) {
      return { content: [{ type: 'text', text: '当前没有定时任务' }] };
    }

    return {
      content: [
        { type: 'text', text: `找到 ${jobs.length} 个任务:\n${JSON.stringify(jobs, null, 2)}` },
      ],
    };
  } catch (error) {
    return errorResult(
      `列出任务失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

// info 执行 cron_delete 工具
// info 调用 Gateway RPC cron.remove 删除指定定时任务
export async function executeCronDelete(
  context: CherryAutonomyContext,
  args: { id: string },
): Promise<ToolContent> {
  if (!args.id?.trim()) {
    return errorResult("错误: 'id' 参数不能为空");
  }

  const manager = await getGatewayManager();
  if (!manager) {
    return errorResult('错误: Gateway 管理器不可用,无法删除定时任务');
  }

  try {
    await manager.rpc('cron.remove', { id: args.id.trim() });

    aiLogger.info('[CherryAutonomyTools:cron_delete] 任务已删除', {
      agentId: context.agentId,
      id: args.id,
    });

    return { content: [{ type: 'text', text: `任务 "${args.id}" 已删除` }] };
  } catch (error) {
    return errorResult(
      `删除任务失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

// info 执行 cron_trigger 工具
// info 调用 Gateway RPC cron.run 立即触发指定定时任务
export async function executeCronTrigger(
  context: CherryAutonomyContext,
  args: { id: string },
): Promise<ToolContent> {
  if (!args.id?.trim()) {
    return errorResult("错误: 'id' 参数不能为空");
  }

  const manager = await getGatewayManager();
  if (!manager) {
    return errorResult('错误: Gateway 管理器不可用,无法触发定时任务');
  }

  try {
    const result = await manager.rpc('cron.run', {
      id: args.id.trim(),
      mode: 'force',
    });

    aiLogger.info('[CherryAutonomyTools:cron_trigger] 任务已触发', {
      agentId: context.agentId,
      id: args.id,
    });

    return {
      content: [
        { type: 'text', text: `任务 "${args.id}" 已触发:\n${JSON.stringify(result, null, 2)}` },
      ],
    };
  } catch (error) {
    return errorResult(
      `触发任务失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

// info 执行 notify 工具
// info 通过 IPC 广播向所有渲染窗口发送通知
export async function executeNotify(
  context: CherryAutonomyContext,
  args: { message: string; level?: 'info' | 'warn' | 'error' },
): Promise<ToolContent> {
  const message = args.message?.trim();
  if (!message) {
    return errorResult("错误: 'message' 参数不能为空");
  }

  const level = args.level ?? 'info';
  const broadcast = await getBroadcastFn();

  if (broadcast) {
    // info 通过 IPC 广播到所有渲染窗口
    try {
      // info 第一个参数为 mainWindow(传 null 表示使用默认主窗口)
      broadcast(null, 'agent:notification', {
        agentId: context.agentId,
        message,
        level,
        timestamp: Date.now(),
      });

      aiLogger.info('[CherryAutonomyTools:notify] 通知已发送', {
        agentId: context.agentId,
        level,
      });

      return {
        content: [{ type: 'text', text: `通知已发送(level=${level}): ${message}` }],
      };
    } catch (error) {
      return errorResult(
        `发送通知失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // info 广播不可用时仅记录日志
  aiLogger.info('[CherryAutonomyTools:notify] IPC 广播不可用,仅记录通知', {
    agentId: context.agentId,
    level,
    message,
  });

  return {
    content: [
      { type: 'text', text: `通知已记录(广播不可用,level=${level}): ${message}` },
    ],
  };
}

// info 执行 config_get 工具
// info 从 Agent configuration 中读取指定键的值
export async function executeConfigGet(
  context: CherryAutonomyContext,
  args: { key: string },
): Promise<ToolContent> {
  if (!args.key?.trim()) {
    return errorResult("错误: 'key' 参数不能为空");
  }

  const service = await getAgentDataService();
  if (!service) {
    return errorResult('错误: Agent 数据服务不可用');
  }

  const agent = service.getAgent(context.agentId);
  if (!agent) {
    return errorResult(`错误: Agent 不存在: ${context.agentId}`);
  }

  const configuration = agent.configuration ?? {};
  const key = args.key.trim();
  const value = configuration[key];

  aiLogger.info('[CherryAutonomyTools:config_get] 配置已查询', {
    agentId: context.agentId,
    key,
  });

  return {
    content: [{ type: 'text', text: `${key} = ${JSON.stringify(value, null, 2)}` }],
  };
}

// info 执行 config_set 工具
// info 将值写入 Agent configuration 中的指定键
// info value 尝试 JSON 解析,失败则作为原始字符串
export async function executeConfigSet(
  context: CherryAutonomyContext,
  args: { key: string; value: string },
): Promise<ToolContent> {
  if (!args.key?.trim()) {
    return errorResult("错误: 'key' 参数不能为空");
  }
  if (args.value === undefined) {
    return errorResult("错误: 'value' 参数不能为空");
  }

  const service = await getAgentDataService();
  if (!service) {
    return errorResult('错误: Agent 数据服务不可用');
  }

  const agent = service.getAgent(context.agentId);
  if (!agent) {
    return errorResult(`错误: Agent 不存在: ${context.agentId}`);
  }

  // info 尝试 JSON 解析 value,失败则作为原始字符串
  let parsedValue: unknown = args.value;
  try {
    parsedValue = JSON.parse(args.value);
  } catch {
    // info 非 JSON 字符串,保留原始文本
  }

  const configuration = agent.configuration ?? {};
  const key = args.key.trim();
  configuration[key] = parsedValue;

  try {
    service.updateAgent(context.agentId, { configuration });

    aiLogger.info('[CherryAutonomyTools:config_set] 配置已更新', {
      agentId: context.agentId,
      key,
    });

    return {
      content: [
        { type: 'text', text: `配置已更新: ${key} = ${JSON.stringify(parsedValue)}` },
      ],
    };
  } catch (error) {
    return errorResult(
      `更新配置失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

// info 创建 Agent 自主工具 MCP Server
// info 每个会话独立构造,绑定当前 Agent 上下文
export async function createCherryAutonomyToolsServer(
  context: CherryAutonomyContext,
): Promise<McpServer> {
  const server = new McpServer(
    { name: 'cherry-autonomy-tools', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 注册 cron_create 工具
  server.registerTool(
    CRON_CREATE_TOOL_NAME,
    {
      description:
        '创建定时任务。提供任务名称、执行消息和调度配置(cron/every/at 三选一)。' +
        'cron 表达式如 "0 9 * * 1-5"(工作日 9 点);' +
        'every 间隔时长如 "30m"/"2h"/"24h";' +
        'at 一次性时间戳如 "2024-01-15T14:30:00+08:00"。',
      inputSchema: {
        name: z.string().min(1).describe('任务名称'),
        message: z.string().min(1).describe('任务执行时发送的消息/指令'),
        cron: z
          .string()
          .optional()
          .describe("Cron 表达式(与 every/at 三选一),如 '0 9 * * 1-5'"),
        every: z
          .string()
          .optional()
          .describe("间隔时长(与 cron/at 三选一),如 '30m'/'2h'/'24h'"),
        at: z
          .string()
          .optional()
          .describe("一次性任务的执行时间(与 cron/every 三选一),RFC3339 格式"),
      },
    },
    async (args) =>
      executeCronCreate(context, args as {
        name: string;
        message: string;
        cron?: string;
        every?: string;
        at?: string;
      }),
  );

  // info 注册 cron_list 工具
  server.registerTool(
    CRON_LIST_TOOL_NAME,
    {
      description: '列出所有定时任务,包括已禁用的任务。返回任务列表的 JSON 表示。',
      inputSchema: {},
    },
    async () => executeCronList(context),
  );

  // info 注册 cron_delete 工具
  server.registerTool(
    CRON_DELETE_TOOL_NAME,
    {
      description: '删除指定的定时任务。需提供任务 ID(可从 cron_list 获取)。',
      inputSchema: {
        id: z.string().min(1).describe('要删除的任务 ID'),
      },
    },
    async (args) => executeCronDelete(context, args as { id: string }),
  );

  // info 注册 cron_trigger 工具
  server.registerTool(
    CRON_TRIGGER_TOOL_NAME,
    {
      description:
        '立即触发指定的定时任务,不等待下一次调度时间。' +
        '用于测试任务配置或强制执行某次任务。需提供任务 ID。',
      inputSchema: {
        id: z.string().min(1).describe('要触发的任务 ID'),
      },
    },
    async (args) => executeCronTrigger(context, args as { id: string }),
  );

  // info 注册 notify 工具
  server.registerTool(
    NOTIFY_TOOL_NAME,
    {
      description:
        '向用户发送通知消息。当任务完成、需要用户关注或报告状态时使用。' +
        '通知会通过 IPC 广播到所有渲染窗口显示给用户。' +
        '提供 message 内容和可选的 level(info/warn/error)。',
      inputSchema: {
        message: z.string().min(1).describe('通知消息内容'),
        level: z
          .enum(['info', 'warn', 'error'])
          .optional()
          .describe('通知级别(默认 info)'),
      },
    },
    async (args) =>
      executeNotify(context, args as {
        message: string;
        level?: 'info' | 'warn' | 'error';
      }),
  );

  // info 注册 config_get 工具
  server.registerTool(
    CONFIG_GET_TOOL_NAME,
    {
      description:
        '读取当前 Agent 的配置项。从 Agent configuration 中读取指定键的值。' +
        '支持点号分隔的键名。返回值的 JSON 表示。',
      inputSchema: {
        key: z
          .string()
          .min(1)
          .describe("配置键名(如 'permissionMode'/'bootstrap_completed')"),
      },
    },
    async (args) => executeConfigGet(context, args as { key: string }),
  );

  // info 注册 config_set 工具
  server.registerTool(
    CONFIG_SET_TOOL_NAME,
    {
      description:
        '更新当前 Agent 的配置项。将值写入 Agent configuration 中的指定键。' +
        'value 参数会尝试 JSON 解析,失败则作为原始字符串保存。',
      inputSchema: {
        key: z
          .string()
          .min(1)
          .describe("配置键名(如 'permissionMode'/'bootstrap_completed')"),
        value: z
          .string()
          .describe("配置值(字符串形式,JSON 解析后写入 configuration)"),
      },
    },
    async (args) => executeConfigSet(context, args as { key: string; value: string }),
  );

  return server;
}

// info 构建自主工具使用指导段落
// info 由 PromptBuilder 在 availableTools 包含自主工具时注入
export function buildCherryAutonomyToolsGuidance(): string {
  return `## 自主工具使用指导

你可以使用以下自主工具管理任务、通知和配置:

- \`cron_create\`: 创建定时任务。提供 name/message 和调度配置(cron/every/at 三选一)。
  - cron: Cron 表达式,如 '0 9 * * 1-5'(工作日 9 点)
  - every: 间隔时长,如 '30m'/'2h'/'24h'
  - at: 一次性时间戳,如 '2024-01-15T14:30:00+08:00'
- \`cron_list\`: 列出所有定时任务(包括已禁用)。
- \`cron_delete\`: 删除指定定时任务(需任务 ID)。
- \`cron_trigger\`: 立即触发指定定时任务(需任务 ID),用于测试或强制执行。
- \`notify\`: 发送通知给用户。提供 message 和可选 level(info/warn/error)。当任务完成、需要用户关注或报告状态时使用。
- \`config_get\`: 读取当前 Agent 的配置项(如 permissionMode/bootstrap_completed)。
- \`config_set\`: 更新当前 Agent 的配置项。value 会尝试 JSON 解析,失败则作为字符串。

使用原则:
- 长时间运行的任务使用 cron_create 调度,避免阻塞当前对话
- 重要状态变更(任务完成、错误发生)通过 notify 通知用户
- 配置查询优先使用 config_get,避免手动猜测配置
- 定时任务管理仅作用于当前 Agent 名下的任务`;
}
