// src/main/utils/nodeServer/server/channels/qq/onebot.types.ts
// info OneBot 桥接配置类型与默认值常量

import type { LocalSttTier } from '../../../../../../shared/ide/voiceSttSettings';

// info OneBot 桥接配置（落 ChannelConfig.custom.onebot_config JSON）
export interface OneBotConfig {
  // info 反向 WS 监听端口
  port: number;
  // info accessToken（可选）
  accessToken?: string;
  // info 私聊白名单（空即全拒）
  allowUsers: string[];
  // info 群聊白名单（空即全拒）
  allowGroups: string[];
  // info 群聊仅 @ 触发
  replyOnlyWhenMentioned: boolean;
  // info 纯文本 @ 别名
  mentionAliases: string[];
  // info 超管 QQ 号列表
  ownerIds: string[];
  // info 管理员 QQ 号列表
  adminIds: string[];
  // info 是否开启语音转文字入站（默认关闭）
  voiceInputEnabled: boolean;
  // info 本地 STT 档位（默认 base）
  voiceSttTier: LocalSttTier;
}

// info 默认端口
export const ONEBOT_DEFAULT_PORT = 6700;
