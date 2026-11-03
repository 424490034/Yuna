/**
 * ChannelCommandCore — 渠道斜杠命令检测与执行
 *
 * 与传输方式解耦：webhook 与轮询型适配器共用同一套命令语义。
 * /new 走渠道线程重建；/compact 走真实 chat:send 压缩路径，不做假回复。
 */

import type { ChannelAdapter, ChannelConfig } from './types';
import { channelThreadService } from './threads/ChannelThreadService';
import type { ResolveChannelThreadInput } from './threads/ChannelThreadService';
import {
  executeQqCommand,
  isQqCommandName,
  normalizeCommandText,
  resolveQqExtraCommandOptions,
  type QqCommandName,
} from './qqCommandCore';
import { defaultLoadChannelConfig, defaultSaveBotModel } from './qqCommandDefaults';
import { buildCommandCatalog, isKnownCommandName } from './commandCatalog';

// info 通用斜杠命令名称
export type ChannelBaseCommandName = 'new' | 'compact' | 'help' | 'whoami';

// info 斜杠命令名称（通用 + QQ / OneBot 扩展）
export type ChannelCommandName = ChannelBaseCommandName | QqCommandName;

// info 斜杠命令匹配结果
export interface ChannelSlashCommand {
  // info 命令名称
  command: ChannelCommandName;
  // info 命令参数
  args?: string;
}

// info 命令执行上下文
export interface ChannelCommandContext {
  // info 适配器实例（用于回复）
  adapter: ChannelAdapter;
  // info 渠道类型
  channelType: string;
  // info 渠道账号
  accountId: string;
  // info 外部聊天 ID
  chatId: string;
  // info 外部用户 ID
  userId: string;
  // info 发送者显示名
  userName: string;
  // info 命令名称
  command: ChannelCommandName;
  // info 命令参数
  args?: string;
  // info 入站消息接收时间戳（用于延迟计算）
  receivedAt?: number;
}

// info 线程服务最小接口（便于单测注入）
export interface ChannelThreadGateway {
  // info 重建线程（旧线程保留）
  reset(input: ResolveChannelThreadInput): Promise<{ threadId: string; yunaWinId: string }>;
  // info 解析或创建线程
  resolveOrCreate(input: ResolveChannelThreadInput): Promise<{ threadId: string; yunaWinId: string }>;
  // info 读取已有绑定
  getBinding(
    channelType: string,
    accountId: string,
    externalChatId: string,
  ): { threadId: string; yunaWinId?: string } | null;
}

// info 命令执行依赖
export interface ChannelCommandDeps {
  // info 线程网关
  threadService: ChannelThreadGateway;
  // info 聊天 RPC 分发
  runChatRpcAction: (
    action: string,
    args: unknown[],
    yunaWinId: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  // info 文本回复
  sendText: (adapter: ChannelAdapter, chatId: string, text: string) => Promise<void>;
  // info 渠道配置加载（QQ / OneBot 命令权限与状态使用）
  loadChannelConfig?: (channelType: string, accountId: string) => Promise<ChannelConfig | null>;
  // info 写入 bot_meta.model（QQ / OneBot 模型切换使用）
  saveBotModel?: (params: {
    channelType: string;
    accountId: string;
    model: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  // info 当前时钟（延迟计算可注入）
  now?: () => number;
}

// info 检测文本是否为受支持的斜杠命令
export function detectSlashCommand(text: string): ChannelSlashCommand | null {
  const normalized = normalizeCommandText(text);
  if (!normalized.startsWith('/')) return null;
  const match = normalized.match(/^\/([\w-]+)/);
  if (!match) return null;
  const command = match[1].toLowerCase();
  if (!isKnownCommandName(command)) return null;
  const args = normalized.replace(/^\/[\w-]+\s*/, '').trim() || undefined;
  return { command: command as ChannelCommandName, args };
}

// info 构造线程解析入参
function buildThreadInput(context: ChannelCommandContext): ResolveChannelThreadInput {
  return {
    channelType: context.channelType,
    accountId: context.accountId,
    externalChatId: context.chatId,
  };
}

// info 线程展示文案
function formatThreadId(threadId: string | undefined): string {
  return threadId ? `\`${threadId}\`` : '未绑定';
}

// info 构造账号 / 聊天 / 线程身份信息
function buildIdentityLines(context: ChannelCommandContext, threadId: string | undefined): string[] {
  return [
    `当前渠道: ${context.channelType}`,
    `账号 ID: \`${context.accountId || '未知'}\``,
    `聊天 ID: \`${context.chatId}\``,
    `线程 ID: ${formatThreadId(threadId)}`,
  ];
}

// info 默认聊天 RPC 分发：延迟加载，避免模块初始化耦合
async function defaultRunChatRpcAction(
  action: string,
  args: unknown[],
  yunaWinId: string,
): Promise<{ ok: boolean; error?: string }> {
  const { runChatRpcAction } = await import('../ideAsync/chatRpc');
  return runChatRpcAction(action, args, yunaWinId);
}

// info 默认文本回复
async function defaultSendText(
  adapter: ChannelAdapter,
  chatId: string,
  text: string,
): Promise<void> {
  await adapter.send({
    channelType: adapter.channelType,
    externalChatId: chatId,
    content: { type: 'text', text },
    isStreaming: false,
    // info 命令回复属控制类：旁路安静时段且不合成语音
    bypassQuietHours: true,
    suppressVoice: true,
  });
}

// info 默认依赖
const DEFAULT_DEPS: ChannelCommandDeps = {
  threadService: channelThreadService,
  runChatRpcAction: defaultRunChatRpcAction,
  sendText: defaultSendText,
  loadChannelConfig: defaultLoadChannelConfig,
  saveBotModel: defaultSaveBotModel,
  now: () => Date.now(),
};

// info 创建命令执行器（依赖可注入）
export function createChannelCommandExecutor(
  overrides: Partial<ChannelCommandDeps> = {},
): (context: ChannelCommandContext) => Promise<boolean> {
  const deps: ChannelCommandDeps = { ...DEFAULT_DEPS, ...overrides };

  return async (context: ChannelCommandContext): Promise<boolean> => {
    const { adapter, chatId } = context;
    try {
      if (isQqCommandName(context.command)) {
        return await executeQqCommand({
          context,
          deps: {
            threadService: deps.threadService,
            runChatRpcAction: deps.runChatRpcAction,
            sendText: deps.sendText,
            loadChannelConfig: deps.loadChannelConfig ?? defaultLoadChannelConfig,
            saveBotModel: deps.saveBotModel ?? defaultSaveBotModel,
            now: deps.now ?? (() => Date.now()),
          },
        });
      }

      if (context.command === 'new' || context.command === 'compact') {
        if (!context.accountId.trim()) {
          await deps.sendText(adapter, chatId, '⚠️ 缺少账号信息，无法执行该命令。');
          return true;
        }
      }

      if (context.command === 'new') {
        const binding = await deps.threadService.reset(buildThreadInput(context));
        await deps.sendText(adapter, chatId, `已创建新会话。\n线程 ID: \`${binding.threadId}\``);
        return true;
      }

      if (context.command === 'compact') {
        const binding = await deps.threadService.resolveOrCreate(buildThreadInput(context));
        const result = await deps.runChatRpcAction(
          'chat:send',
          [{ threadId: binding.threadId, text: '/compact' }],
          binding.yunaWinId,
        );
        if (!result.ok) {
          await deps.sendText(adapter, chatId, '⚠️ 会话压缩失败，请稍后重试。');
          return true;
        }
        await deps.sendText(adapter, chatId, '已发起会话压缩。');
        return true;
      }

      const binding = deps.threadService.getBinding(
        context.channelType,
        context.accountId,
        chatId,
      );

      if (context.command === 'help') {
        // info 条件命令（/找 与审批指令）按当前渠道配置开关展示
        const helpConfig = (await deps.loadChannelConfig?.(context.channelType, context.accountId)) ?? null;
        const lines = [
          '可用命令：',
          ...buildCommandCatalog(
            context.channelType,
            resolveQqExtraCommandOptions(context.channelType, helpConfig),
          ).map((cmd) => `/${cmd.name} - ${cmd.description}`),
          '',
          ...buildIdentityLines(context, binding?.threadId),
        ];
        await deps.sendText(adapter, chatId, lines.join('\n'));
        return true;
      }

      const whoamiLines = [
        ...buildIdentityLines(context, binding?.threadId),
        '',
        '将此值添加到允许列表中即可接收通知。',
      ];
      await deps.sendText(adapter, chatId, whoamiLines.join('\n'));
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[ChannelCommandCore] 命令处理失败: ${context.command}`, message);
      await deps.sendText(adapter, chatId, '⚠️ 命令处理失败，请稍后重试。');
      return true;
    }
  };
}

// info 默认命令执行器
export const executeChannelCommand = createChannelCommandExecutor();
