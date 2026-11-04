/**
 * qqCommandCore — QQ / OneBot 斜杠命令扩展核心
 *
 * 负责扩展命令识别、角色权限解析与执行派发，
 * 通过注入依赖与共享 ChannelCommandCore 解耦，避免把 QQ 专属逻辑塞进通用核心。
 */

import type { ChannelConfig, ChannelHealth } from './types';
import type { ChannelCommandContext, ChannelCommandDeps } from './ChannelCommandCore';
import { stripLeadingMentionPlaceholders } from './qq/onebot/onebotMention';
import {
  buildBotStatusText,
  buildPingText,
  readCustom,
  readJsonObject,
  resolveCommandRole,
} from './qqCommandView';

// info QQ / OneBot 扩展命令名称
export type QqCommandName = 'model' | 'stop' | 'bot-status' | 'bot-ping' | 'bot-help';

// info 扩展命令定义
export interface QqCommandDefinition {
  // info 命令名称
  name: QqCommandName;
  // info 命令说明
  description: string;
}

// info 扩展命令清单
export const QQ_COMMANDS: ReadonlyArray<QqCommandDefinition> = [
  { name: 'model', description: '切换当前 bot 默认模型（超管/管理员）' },
  { name: 'stop', description: '中止当前会话轮次（超管/管理员）' },
  { name: 'bot-status', description: '查看连接状态、模型与白名单摘要' },
  { name: 'bot-ping', description: '查看消息处理往返延迟' },
  { name: 'bot-help', description: '显示 QQ / OneBot 命令清单' },
];

// info 条件命令：仅在对应开关开启时展示
export interface QqExtraCommandOptions {
  // info 历史检索开关
  historySearchEnabled?: boolean;
  // info 审批/提问转发开关
  approvalRelayEnabled?: boolean;
}

// info 构造条件命令清单（/找 与审批回复指令）
export function buildQqExtraCommands(
  options: QqExtraCommandOptions = {},
): ReadonlyArray<{ name: string; description: string }> {
  // info 条件命中才追加的命令
  const extras: Array<{ name: string; description: string }> = [];
  if (options.historySearchEnabled === true) {
    extras.push({ name: '找', description: '检索本会话最近 7 天归档消息' });
  }
  if (options.approvalRelayEnabled === true) {
    extras.push(
      { name: 'approve', description: '批准当前待处理的工具审批（超管/管理员）' },
      { name: 'deny', description: '拒绝当前待处理的工具审批（超管/管理员）' },
      { name: 'answer', description: '回答当前待处理的提问（超管/管理员）' },
    );
  }
  return extras;
}

// info 从渠道配置解析条件命令开关（OneBot 读取 onebot_config，QQ 无此能力即全关）
export function resolveQqExtraCommandOptions(
  channelType: string,
  config: ChannelConfig | null,
): QqExtraCommandOptions {
  if (channelType !== 'onebot') {
    return {};
  }
  const onebot = readJsonObject(readCustom(config).onebot_config);
  return {
    historySearchEnabled: onebot.historySearchEnabled === true,
    approvalRelayEnabled: onebot.approvalRelayEnabled === true,
  };
}

// info 判别渠道是否属于 QQ 家族
export function isQqFamilyChannel(channelType: string): boolean {
  return channelType === 'qq' || channelType === 'onebot';
}

// info 判别命令是否为 QQ / OneBot 扩展命令
export function isQqCommandName(name: string): name is QqCommandName {
  return QQ_COMMANDS.some((item) => item.name === name);
}

// info 归一命令文本：剥离 QQ 官方 at 段、@数字 / @全体成员 与别名前缀
export function normalizeCommandText(text: string, aliases: string[] = []): string {
  let result = text.trimStart();
  // info 连续剥离 QQ 官方 <@!id> / <@id> 前导（id 可能为 openid 字符串）
  for (;;) {
    const officialMention = result.match(/^<@!?[^>\s]+>\s*/);
    if (!officialMention) {
      break;
    }
    result = result.slice(officialMention[0].length).trimStart();
  }
  return stripLeadingMentionPlaceholders(result, { aliases });
}

// info 构造扩展命令清单文案
export function buildBotHelpText(options: QqExtraCommandOptions = {}): string {
  return [
    '可用命令：',
    ...QQ_COMMANDS.map((item) => `/${item.name} - ${item.description}`),
    ...buildQqExtraCommands(options).map((item) => `/${item.name} - ${item.description}`),
  ].join('\n');
}

// info 扩展命令执行依赖
export interface QqCommandExecutionDeps {
  // info 线程绑定查询
  threadService: Pick<ChannelCommandDeps['threadService'], 'getBinding'>;
  // info 聊天 RPC 分发
  runChatRpcAction: ChannelCommandDeps['runChatRpcAction'];
  // info 文本回复
  sendText: ChannelCommandDeps['sendText'];
  // info 渠道配置加载
  loadChannelConfig: NonNullable<ChannelCommandDeps['loadChannelConfig']>;
  // info 模型写入
  saveBotModel: NonNullable<ChannelCommandDeps['saveBotModel']>;
  // info 当前时钟
  now: NonNullable<ChannelCommandDeps['now']>;
}

// info 读取当前渠道配置（异常时返回 null）
async function loadConfig(
  context: ChannelCommandContext,
  deps: QqCommandExecutionDeps,
): Promise<ChannelConfig | null> {
  try {
    return await deps.loadChannelConfig(context.channelType, context.accountId);
  } catch {
    // info 配置读取失败按不可用处理，命令侧给出明确拒绝文案
    return null;
  }
}

// info 校验 owner/admin 权限
async function requirePrivilege(
  context: ChannelCommandContext,
  deps: QqCommandExecutionDeps,
): Promise<{ allowed: boolean; message?: string }> {
  const config = await loadConfig(context, deps);
  if (!config) {
    return { allowed: false, message: '⚠️ 无法读取当前 bot 配置，命令已拒绝。' };
  }
  const role = resolveCommandRole(context.channelType, config, context.userId);
  if (role === 'guest') {
    return { allowed: false, message: '⚠️ 权限不足：该命令仅限超管/管理员使用。' };
  }
  return { allowed: true };
}

// info 执行 /model
async function executeModelCommand(
  context: ChannelCommandContext,
  deps: QqCommandExecutionDeps,
): Promise<void> {
  const model = (context.args ?? '').trim();
  if (!model) {
    await deps.sendText(context.adapter, context.chatId, '用法：/model <模型ID>');
    return;
  }
  const auth = await requirePrivilege(context, deps);
  if (!auth.allowed) {
    await deps.sendText(context.adapter, context.chatId, auth.message ?? '⚠️ 权限不足。');
    return;
  }
  const result = await deps.saveBotModel({
    channelType: context.channelType,
    accountId: context.accountId,
    model,
  });
  if (!result.ok) {
    await deps.sendText(
      context.adapter,
      context.chatId,
      `⚠️ 模型切换失败：${result.error ?? '未知错误'}`,
    );
    return;
  }
  await deps.sendText(context.adapter, context.chatId, `已切换模型为 \`${model}\`。`);
}

// info 执行 /stop
async function executeStopCommand(
  context: ChannelCommandContext,
  deps: QqCommandExecutionDeps,
): Promise<void> {
  const auth = await requirePrivilege(context, deps);
  if (!auth.allowed) {
    await deps.sendText(context.adapter, context.chatId, auth.message ?? '⚠️ 权限不足。');
    return;
  }
  const binding = deps.threadService.getBinding(
    context.channelType,
    context.accountId,
    context.chatId,
  );
  if (!binding) {
    await deps.sendText(context.adapter, context.chatId, '当前没有进行中的会话。');
    return;
  }
  const result = await deps.runChatRpcAction(
    'chat:abort',
    [binding.threadId],
    binding.yunaWinId ?? '',
  );
  if (!result.ok) {
    await deps.sendText(context.adapter, context.chatId, '⚠️ 中止失败，请稍后重试。');
    return;
  }
  await deps.sendText(
    context.adapter,
    context.chatId,
    `已请求中止当前轮次（线程 \`${binding.threadId}\`）。`,
  );
}

// info 执行 /bot-status
async function executeStatusCommand(
  context: ChannelCommandContext,
  deps: QqCommandExecutionDeps,
): Promise<void> {
  const config = await loadConfig(context, deps);
  if (!config) {
    await deps.sendText(context.adapter, context.chatId, '⚠️ 无法读取当前 bot 配置。');
    return;
  }
  let health: ChannelHealth | null = null;
  try {
    health = await context.adapter.healthCheck();
  } catch {
    // info 健康检查失败按未知态展示，不阻断命令回复
    health = null;
  }
  const binding = deps.threadService.getBinding(
    context.channelType,
    context.accountId,
    context.chatId,
  );
  await deps.sendText(
    context.adapter,
    context.chatId,
    buildBotStatusText({
      channelType: context.channelType,
      config,
      health,
      ...(binding ? { bindingThreadId: binding.threadId } : {}),
    }),
  );
}

// info 执行 QQ / OneBot 扩展命令（返回 true 表示已处理）
export async function executeQqCommand(params: {
  context: ChannelCommandContext;
  deps: QqCommandExecutionDeps;
}): Promise<boolean> {
  const { context, deps } = params;
  if (!isQqCommandName(context.command) || !isQqFamilyChannel(context.channelType)) {
    return false;
  }

  if (context.command === 'bot-help') {
    // info 条件命令（/找 与审批指令）依赖当前配置开关
    const config = await loadConfig(context, deps);
    await deps.sendText(
      context.adapter,
      context.chatId,
      buildBotHelpText(resolveQqExtraCommandOptions(context.channelType, config)),
    );
    return true;
  }

  if (context.command === 'bot-ping') {
    await deps.sendText(
      context.adapter,
      context.chatId,
      buildPingText(context.receivedAt, deps.now()),
    );
    return true;
  }

  if (!context.accountId.trim()) {
    await deps.sendText(context.adapter, context.chatId, '⚠️ 缺少账号信息，无法执行该命令。');
    return true;
  }

  if (context.command === 'model') {
    await executeModelCommand(context, deps);
    return true;
  }
  if (context.command === 'stop') {
    await executeStopCommand(context, deps);
    return true;
  }
  await executeStatusCommand(context, deps);
  return true;
}
