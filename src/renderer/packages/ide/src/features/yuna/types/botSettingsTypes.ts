import type { AgentSkill } from '../types/agentSettingsTypes';
import type { LocalTtsModelId } from '../../../../../../../shared/ide/localVoiceModels';

export type BotComposerMode = 'agent' | 'ask' | 'plan' | 'team';

export type BotPlatform = 'feishu' | 'telegram' | 'qq' | 'wechat' | 'onebot';

export type TelegramBotConfig = {
	botToken?: string;
	proxyUrl?: string;
	allowedChatIds?: string[];
	requireMentionInGroups?: boolean;
};

export type FeishuBotConfig = {
	appId?: string;
	appSecret?: string;
	encryptKey?: string;
	verificationToken?: string;
	proxyUrl?: string;
	allowedChatIds?: string[];
	streamingCard?: boolean;
	/**
	 * Optional manually-pasted user_access_token. Required for the task and
	 * member tools (`feishu_*_task`, `get_feishu_users`) — tenant_access_token
	 * cannot read "我负责的" tasks or search the contact directory.
	 */
	userAccessToken?: string;
	/** Refresh token paired with userAccessToken. Used for silent re-issuance. */
	userRefreshToken?: string;
	/** Epoch ms when userAccessToken expires. Refresh kicks in 60s before this. */
	userAccessTokenExpiresAt?: number;
	/** Optional open_id of the authorized user, for display only. */
	userAuthorizedOpenId?: string;
	/** Optional display name of the authorized user, for display only. */
	userAuthorizedName?: string;
};

// info OneBot 桥接配置（QQ 平台进阶模式 B；落 ChannelConfig.custom.onebot_config JSON）
/** OneBot 安静时段区间（HH:mm，支持跨天） */
export type OneBotQuietHoursRange = {
	/** 开始时刻 */
	start: string;
	/** 结束时刻 */
	end: string;
	/** 仅工作日生效 */
	weekdaysOnly: boolean;
};

export type OneBotBridgeConfig = {
	/** 是否启用桥接（true 即面板模式 B：平台值为 'onebot'，模式 A 凭据不再必填） */
	enabled: boolean;
	/** 反向 WS 监听端口（缺省 6700，由协议端反向接入） */
	port?: number;
	/** accessToken（可选，与协议端一致用于 WS 鉴权） */
	accessToken?: string;
	/** 私聊白名单（QQ 号列表，空即全拒） */
	allowUsers?: string[];
	/** 群聊白名单（群号列表，空即全拒） */
	allowGroups?: string[];
	/** 群聊仅 @ 触发（缺省 true） */
	replyOnlyWhenMentioned?: boolean;
	/** 纯文本 @ 别名（无需 @ 段也可命中） */
	mentionAliases?: string[];
	/** 超管 QQ 号列表 */
	ownerIds?: string[];
	/** 管理员 QQ 号列表 */
	adminIds?: string[];
	/** 是否开启审批/提问卡片转发（缺省 false） */
	approvalRelayEnabled?: boolean;
	/** 是否开启语音转文字入站（缺省 false） */
	voiceInputEnabled?: boolean;
	/** 是否开启语音回复（本地 TTS，缺省 false） */
	voiceOutputEnabled?: boolean;
	/** 本地 TTS 模型（缺省 MMS English） */
	voiceModel?: LocalTtsModelId;
	/** TTS 音色名称（模型支持时生效） */
	voiceName?: string;
	/** 参与语音合成的文本长度上限（缺省 200） */
	voiceMaxChars?: number;
	/** 是否开启历史归档（缺省 true） */
	historyArchiveEnabled?: boolean;
	/** 是否开启 /找 历史检索（缺省 false） */
	historySearchEnabled?: boolean;
	/** 是否开启防撤回回显（缺省 true，仅归档可用时生效） */
	antiRecallEnabled?: boolean;
	/** 是否开启刷屏拦截（缺省 false） */
	spamGuardEnabled?: boolean;
	/** 敏感词列表（命中替换为 ***） */
	sensitiveWords?: string[];
	/** 是否开启安静时段（缺省 false） */
	quietHoursEnabled?: boolean;
	/** 安静时段区间 */
	quietHoursRange?: OneBotQuietHoursRange;
	/** 安静时段出站策略（缺省 notice） */
	quietHoursMode?: 'notice' | 'silent';
	/** 群管总开关，缺省关闭 */
	groupAdminEnabled?: boolean;
	/** 群管子项，缺省全关 */
	groupAdminItems?: Partial<Record<OneBotGroupAdminItem, boolean>>;
	/** 运营玩法总开关，缺省关闭 */
	operationsEnabled?: boolean;
	/** 运营玩法子项，缺省全关 */
	operationItems?: Partial<Record<OneBotOperationItem, boolean>>;
	/** 省 token 唤醒，缺省关闭 */
	tokenSavingEnabled?: boolean;
	/** 省 token 唤醒价值阈值，缺省 40 */
	tokenSavingThreshold?: number;
	/** agent 工具集开关，缺省关闭 */
	agentToolsEnabled?: boolean;
	/** agent 工具最低角色，缺省 guest 只读 */
	agentToolsRoleAccess?: OneBotAgentToolRole;
	/** webhook 推送令牌 */
	webhookToken?: string;
};

/** 群管子项键 */
export type OneBotGroupAdminItem =
	| 'mute'
	| 'unmute'
	| 'kick'
	| 'clear'
	| 'notice'
	| 'essence'
	| 'card'
	| 'title'
	| 'setAdmin'
	| 'unsetAdmin';

/** 运营玩法子项键 */
export type OneBotOperationItem =
	| 'checkin'
	| 'points'
	| 'fortune'
	| 'dice'
	| 'idiom'
	| 'poll'
	| 'todo'
	| 'leaderboard'
	| 'reminder'
	| 'broadcast'
	| 'webhook'
	| 'joinApproval'
	| 'dailyReport';

/** agent 工具角色 */
export type OneBotAgentToolRole = 'guest' | 'member' | 'admin' | 'owner';

export type QqAccessMode = 'open' | 'allowlist' | 'disabled';

export type QqAccessConfig = {
	/** 私聊（c2c）访问档位 */
	c2c: QqAccessMode;
	/** 群聊（group）访问档位 */
	group: QqAccessMode;
};

export type QqBotConfig = {
	/** QQ 开放平台 App ID */
	appId?: string;
	/** QQ 开放平台 Client Secret */
	clientSecret?: string;
	proxyUrl?: string;
	allowedChatIds?: string[];
	/** 私聊/群聊三档访问策略（缺省 open，开箱即可对话；可切换白名单收紧） */
	access?: QqAccessConfig;
	/** 超管 ID 列表（模式 A 生效，写入 bot_meta.ownerIds） */
	ownerIds?: string[];
	/** 管理员 ID 列表（模式 A 生效，写入 bot_meta.adminIds） */
	adminIds?: string[];
};

export type WechatBotConfig = {
	/** 扫码换取的访问令牌 */
	botToken?: string;
	/** 服务端点（扫码返回，缺省回落到默认地址） */
	baseUrl?: string;
	/** 登录用户标识 */
	userId?: string;
	/** 已登录的机器人 id（用于断开登录） */
	botId?: string;
	proxyUrl?: string;
	allowedChatIds?: string[];
};

export type BotIntegrationConfig = {
	id: string;
	name: string;
	platform: BotPlatform;
	enabled?: boolean;
	/** 推理模型（模型目录条目 id）；写入 bot_meta.model 由运行时解析为 runtimeConfigOverride */
	defaultModelId?: string;
	/** 绑定 Agent（负责人设/工具/MCP/权限档位）；写入渠道 agentId 列 */
	agentId?: string;
	defaultMode?: BotComposerMode;
	defaultWorkspaceRoot?: string;
	workspaceRoots?: string[];
	/** 是否允许私聊工作区编排（群聊始终不可用） */
	orchestrationEnabled?: boolean;
	/** 渠道控制室工作区根；为空时使用 userData 沙箱 */
	supervisorWorkspaceRoot?: string;
	/** 派发默认等待秒数（0 表示立即返回） */
	orchestrationWaitSeconds?: number;
	/** 编排任务最长执行毫秒数 */
	orchestrationTaskTimeoutMs?: number;
	allowedReplyChatIds?: string[];
	allowedReplyUserIds?: string[];
	systemPrompt?: string;
	skills?: AgentSkill[];
	telegram?: TelegramBotConfig;
	feishu?: FeishuBotConfig;
	qq?: QqBotConfig;
	wechat?: WechatBotConfig;
	/** OneBot 桥接配置（platform='onebot' 时的平台字段，与 telegram/feishu 等同构） */
	onebot?: OneBotBridgeConfig;
};

export function createEmptyBotIntegration(): BotIntegrationConfig {
	return {
		id:
			typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
				? crypto.randomUUID()
				: `bot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		name: '',
		platform: 'telegram',
		enabled: false,
		defaultMode: 'agent',
		workspaceRoots: [],
		orchestrationEnabled: true,
		supervisorWorkspaceRoot: '',
		orchestrationWaitSeconds: 30,
		orchestrationTaskTimeoutMs: 30 * 60 * 1000,
		allowedReplyChatIds: [],
		allowedReplyUserIds: [],
		skills: [],
		telegram: {
			requireMentionInGroups: true,
			allowedChatIds: [],
		},
		feishu: {
			allowedChatIds: [],
			streamingCard: true,
		},
		qq: {
			allowedChatIds: [],
			access: { c2c: 'open', group: 'open' },
		},
		wechat: {
			allowedChatIds: [],
		},
		onebot: {
			enabled: false,
			allowUsers: [],
			allowGroups: [],
		},
	};
}
