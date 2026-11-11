// src/main/utils/nodeServer/server/channels/qq/onebot.types.ts
// info OneBot 桥接配置类型与默认值常量

import type { LocalSttTier } from '../../../../../../shared/ide/voiceSttSettings';
import type { LocalTtsModelId } from '../../../../../../shared/ide/localVoiceModels';

// info 安静时段区间（HH:mm，支持跨天）
export interface OneBotQuietHoursRange {
  // info 开始时刻
  start: string;
  // info 结束时刻
  end: string;
  // info 仅工作日生效
  weekdaysOnly: boolean;
}

// info 安静时段出站策略：提示或静默
export type OneBotQuietHoursMode = 'notice' | 'silent';

// info 群管子项开关
export interface OneBotGroupAdminItems {
  // info 禁言
  mute: boolean;
  // info 解除禁言
  unmute: boolean;
  // info 踢人
  kick: boolean;
  // info 清屏
  clear: boolean;
  // info 群公告
  notice: boolean;
  // info 设置精华
  essence: boolean;
  // info 设置群名片
  card: boolean;
  // info 设置头衔
  title: boolean;
  // info 设置管理员
  setAdmin: boolean;
  // info 撤销管理员
  unsetAdmin: boolean;
}

// info 运营玩法子项开关
export interface OneBotOperationItems {
  // info 签到
  checkin: boolean;
  // info 积分
  points: boolean;
  // info 运势抽签
  fortune: boolean;
  // info 骰子
  dice: boolean;
  // info 成语接龙
  idiom: boolean;
  // info 投票
  poll: boolean;
  // info 群待办
  todo: boolean;
  // info 活跃榜
  leaderboard: boolean;
  // info 定时提醒
  reminder: boolean;
  // info 定时播报
  broadcast: boolean;
  // info 入站 webhook
  webhook: boolean;
  // info 入群审批
  joinApproval: boolean;
  // info 群日报
  dailyReport: boolean;
}

// info agent 工具最低角色
export type OneBotAgentToolRole = 'guest' | 'member' | 'admin' | 'owner';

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
  // info 是否开启审批/提问卡片转发（默认关闭）
  approvalRelayEnabled: boolean;
  // info 是否开启语音转文字入站（默认关闭）
  voiceInputEnabled: boolean;
  // info 本地 STT 档位（默认 base）
  voiceSttTier: LocalSttTier;
  // info 是否显式配置了 voiceSttTier（false 时跟随全局当前档位）
  voiceSttTierExplicit: boolean;
  // info 是否开启语音回复（默认关闭）
  voiceOutputEnabled?: boolean;
  // info 本地 TTS 模型（默认 MMS English）
  voiceModel?: LocalTtsModelId;
  // info 音色（仅支持音色的模型生效）
  voiceName?: string;
  // info 参与语音合成的文本长度上限（默认 200，超长只发文本）
  voiceMaxChars?: number;
  // info 是否开启历史归档（默认开启）
  historyArchiveEnabled: boolean;
  // info 是否开启 /找 历史检索（默认关闭）
  historySearchEnabled: boolean;
  // info 是否开启防撤回回显（默认开启，仅归档可用时生效）
  antiRecallEnabled: boolean;
  // info 是否开启刷屏拦截（默认关闭）
  spamGuardEnabled: boolean;
  // info 刷屏窗口内允许的消息条数（默认 5）
  spamGuardMaxMessages: number;
  // info 刷屏滑动窗口毫秒数（默认 10000）
  spamGuardWindowMs: number;
  // info 敏感词列表（命中替换为 ***）
  sensitiveWords: string[];
  // info 是否开启安静时段（默认关闭）
  quietHoursEnabled: boolean;
  // info 安静时段区间
  quietHoursRange: OneBotQuietHoursRange;
  // info 安静时段出站策略（默认提示）
  quietHoursMode: OneBotQuietHoursMode;
  // info 群管总开关（默认关闭）
  groupAdminEnabled?: boolean;
  // info 群管子项（缺省全部关闭）
  groupAdminItems?: Partial<OneBotGroupAdminItems>;
  // info 运营玩法总开关（默认关闭）
  operationsEnabled?: boolean;
  // info 玩法子项（缺省全部关闭）
  operationItems?: Partial<OneBotOperationItems>;
  // info 省 token 唤醒（默认关闭）
  tokenSavingEnabled?: boolean;
  // info 省 token 评分阈值（默认 40）
  tokenSavingThreshold?: number;
  // info agent 工具集开关（默认关闭）
  agentToolsEnabled?: boolean;
  // info agent 工具最低角色（默认 guest 只读）
  agentToolsRoleAccess?: OneBotAgentToolRole;
  /** webhook 推送令牌，留空时拒绝外部推送 */
  webhookToken?: string;
}

// info 默认端口
export const ONEBOT_DEFAULT_PORT = 6700;

// info 语音回复默认文本长度上限
export const ONEBOT_DEFAULT_VOICE_MAX_CHARS = 200;

// info 刷屏窗口内默认允许条数
export const ONEBOT_DEFAULT_SPAM_MAX_MESSAGES = 5;

// info 刷屏默认窗口毫秒数（10 秒）
export const ONEBOT_DEFAULT_SPAM_WINDOW_MS = 10_000;

// info 安静时段默认开始时刻
export const ONEBOT_DEFAULT_QUIET_START = '23:00';

// info 安静时段默认结束时刻
export const ONEBOT_DEFAULT_QUIET_END = '08:00';

// info 安静时段默认出站提示
export const ONEBOT_QUIET_NOTICE_TEXT = '当前为安静时段，消息已静默';
