/**
 * commandCatalog — 渠道斜杠命令清单
 *
 * 通用命令始终可用，QQ / OneBot 额外追加扩展命令；
 * 清单用于命令识别与 /help 展示。
 */

import type { ChannelBaseCommandName, ChannelCommandName } from './ChannelCommandCore';
import {
  buildQqExtraCommands,
  QQ_COMMANDS,
  type QqExtraCommandOptions,
} from './qqCommandCore';

// info 通用命令清单
export const BASE_COMMANDS: ReadonlyArray<{
  name: ChannelBaseCommandName;
  description: string;
}> = [
  { name: 'new', description: '创建新会话' },
  { name: 'compact', description: '压缩当前会话上下文' },
  { name: 'help', description: '显示可用命令' },
  { name: 'whoami', description: '显示当前账号 / 聊天 / 线程信息' },
];

// info 判别命令是否受支持
export function isKnownCommandName(name: string): boolean {
  return (
    BASE_COMMANDS.some((item) => item.name === name) ||
    QQ_COMMANDS.some((item) => item.name === name)
  );
}

// info 构造完整命令清单（QQ / OneBot 追加扩展命令与条件命令）
export function buildCommandCatalog(
  channelType: string,
  options: QqExtraCommandOptions = {},
): ReadonlyArray<{
  name: ChannelCommandName | string;
  description: string;
}> {
  if (channelType !== 'qq' && channelType !== 'onebot') {
    return BASE_COMMANDS;
  }
  return [...BASE_COMMANDS, ...QQ_COMMANDS, ...buildQqExtraCommands(options)];
}
