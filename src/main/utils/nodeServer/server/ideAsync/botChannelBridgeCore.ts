/**
 * botChannelBridgeCore — Bot 集成配置 → Channels 渠道配置转换核心（洋葱圈纯函数，无 IO）
 * 基准：Design Doc §四 字段映射表；支持 feishu/telegram/discord/slack/qq/wechat/onebot 七平台
 */

/** 支持的平台白名单 */
const SUPPORTED = new Set(['feishu', 'telegram', 'discord', 'slack', 'qq', 'wechat', 'onebot']);

/** 平台必填凭据字段（缺失即转换失败） */
const REQUIRED_FIELDS: Record<string, string[]> = {
  telegram: ['bot_token'],
  slack: ['bot_token', 'app_token'],
  discord: ['bot_token'],
  feishu: ['app_id', 'app_secret'],
  qq: ['app_id', 'client_secret'],
  wechat: ['bot_token', 'base_url'],
  onebot: [],
};

/** 平台白名单目标字段（bot 级 allowedReplyChatIds 合并到该字段） */
const CHAT_WHITELIST_FIELD: Record<string, string> = {
  telegram: 'allowed_chat_ids',
  feishu: 'allowed_chat_ids',
  discord: 'allowed_channel_ids',
  slack: 'allowed_channel_ids',
  qq: 'allowed_chat_ids',
  wechat: 'allowed_chat_ids',
};

/** 生成关联键：channelType + accountId */
export function keyOf(channelType: string, accountId: string): string {
  return `${channelType}:${accountId}`;
}

/** 宽松字符串读取（trim 后空串返回 undefined） */
function str(v: unknown): string | undefined {
  if (typeof v !== 'string') {
    return undefined;
  }
  const t = v.trim();
  return t === '' ? undefined : t;
}

/** 宽松对象读取 */
function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

/** 字符串数组归一（过滤空串/空白项） */
function strList(v: unknown): string[] {
  if (!Array.isArray(v)) {
    return [];
  }
  return v
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item !== '');
}

/** 合并去重两个字符串列表 */
function mergeUnique(a: string[], b: string[]): string[] {
  return Array.from(new Set([...a, ...b]));
}

/** QQ 访问档位合法值集合 */
const QQ_ACCESS_MODES = new Set(['open', 'allowlist', 'disabled']);

/** 归一 QQ 访问档位：非法或缺失回落 allowlist（与适配器失败关闭语义一致） */
function qqAccessMode(v: unknown): string {
  return typeof v === 'string' && QQ_ACCESS_MODES.has(v) ? v : 'allowlist';
}

/**
 * 单个 Bot 集成配置 → Channel 配置形状
 * 非法平台或必填凭据缺失返回 null（调用方计入 skipped）
 */
export function botToChannelConfig(raw: unknown): Record<string, unknown> | null {
  const src = obj(raw);
  const platform = str(src.platform);
  if (!platform || !SUPPORTED.has(platform)) {
    return null;
  }
  const id = str(src.id);
  if (!id) {
    return null;
  }

  const platformCfg = obj(src[platform]);
  const botToken = str(platformCfg.botToken);
  const appToken = str(platformCfg.appToken);
  const appId = str(platformCfg.appId);
  const appSecret = str(platformCfg.appSecret);

  const cfg: Record<string, unknown> = {
    channelType: platform,
    accountId: id,
    name: str(src.name) ?? id,
    enabled: src.enabled !== false,
  };
  // info agentId 只接受显式绑定的 Agent（负责人设/工具/MCP），不再用模型目录 id 误填
  const boundAgentId = str(src.agentId);
  if (boundAgentId !== undefined) {
    cfg.agentId = boundAgentId;
  }

  // info 平台凭据字段映射
  switch (platform) {
    case 'telegram':
      cfg.bot_token = botToken;
      cfg.require_mention_in_groups = platformCfg.requireMentionInGroups === true;
      break;
    case 'slack':
      cfg.bot_token = botToken;
      cfg.app_token = appToken;
      break;
    case 'discord':
      cfg.bot_token = botToken;
      cfg.require_mention_in_guilds = platformCfg.requireMentionInGuilds === true;
      break;
    case 'feishu':
      cfg.app_id = appId;
      cfg.app_secret = appSecret;
      cfg.encrypt_key = str(platformCfg.encryptKey);
      cfg.verification_token = str(platformCfg.verificationToken);
      cfg.domain = 'feishu';
      break;
    case 'qq':
      // info QQ 开放平台应用凭据（与运行时 QqAdapter 读取字段一致）
      cfg.app_id = str(platformCfg.appId);
      cfg.client_secret = str(platformCfg.clientSecret);
      break;
    case 'wechat':
      // info 微信机器人凭据由扫码换取，落库字段与运行时 WechatBotAdapter 一致
      cfg.bot_token = str(platformCfg.botToken);
      cfg.base_url = str(platformCfg.baseUrl);
      cfg.ilink_user_id = str(platformCfg.userId);
      break;
    default:
      break;
  }
  // info 必填凭据校验（缺失/空白即失败）
  for (const field of REQUIRED_FIELDS[platform] ?? []) {
    if (!str(cfg[field])) {
      return null;
    }
  }

  // info 白名单：bot 级 allowedReplyChatIds 与平台级配置合并去重
  // info 无 CHAT_WHITELIST_FIELD 映射的平台（如 onebot，白名单语义由 onebot_config 承载）跳过写入
  const whitelistField = CHAT_WHITELIST_FIELD[platform];
  if (whitelistField) {
    const botLevel = strList(src.allowedReplyChatIds);
    const platformLevel = strList(platformCfg.allowedChatIds ?? platformCfg.allowedChannelIds);
    cfg[whitelistField] = mergeUnique(botLevel, platformLevel);
  }

  // info 用户白名单与人设/技能/工作目录/模型/Agent/OAuth 进 custom.bot_meta
  // info 该字段由 botRuntimeCore 在渠道入站处理时消费（面板配置真正生效的唯一来源）
  const meta: Record<string, unknown> = {
    allowed_user_ids: strList(src.allowedReplyUserIds),
    systemPrompt: str(src.systemPrompt),
    defaultWorkspaceRoot: str(src.defaultWorkspaceRoot),
    skills: Array.isArray(src.skills) ? src.skills : [],
    workspaceRoots: Array.isArray(src.workspaceRoots) ? src.workspaceRoots : [],
    model: str(src.defaultModelId),
    agentId: str(src.agentId),
  };
  if (platform === 'feishu') {
    // info 飞书 OAuth 字段透传（user_access_token 续签链路依赖）
    meta.feishuOAuth = {
      userAccessToken: str(platformCfg.userAccessToken),
      userRefreshToken: str(platformCfg.userRefreshToken),
      userAccessTokenExpiresAt:
        typeof platformCfg.userAccessTokenExpiresAt === 'number'
          ? platformCfg.userAccessTokenExpiresAt
          : undefined,
      userAuthorizedOpenId: str(platformCfg.userAuthorizedOpenId),
      userAuthorizedName: str(platformCfg.userAuthorizedName),
    };
  }
  if (platform === 'qq') {
    // info 角色权限（模式 A）：与既有 meta 合并，运行时按 bot_meta.ownerIds/adminIds 判定
    meta.ownerIds = strList(platformCfg.ownerIds);
    meta.adminIds = strList(platformCfg.adminIds);
  }
  // info custom 载体：bot_meta 必落，OneBot 桥接参数再追加 onebot_config
  const custom: Record<string, string> = { bot_meta: JSON.stringify(meta) };
  if (platform === 'qq') {
    // info QQ 三档访问策略（c2c / group）：独立键存放，不与 bot_meta 合并，避免覆盖运行时元数据
    const access = obj(platformCfg.access);
    custom.qq_access = JSON.stringify({
      c2c: qqAccessMode(access.c2c),
      group: qqAccessMode(access.group),
    });
  }
  if (platform === 'onebot') {
    // info OneBot 桥接参数（端口/token/白名单/别名/角色）整体序列化，与运行时 parseOneBotConfig 读取字段一致
    custom.onebot_config = JSON.stringify(platformCfg);
  }
  cfg.custom = custom;

  return cfg;
}

/** 差异计划出参 */
export type SyncPlanResult = {
  /** 需新增或变更的配置（含禁用项——配置保留由存储承载） */
  upserts: Array<Record<string, unknown>>;
  /** 需启动的关联键列表 */
  connects: string[];
  /** 需停止的关联键列表 */
  disconnects: string[];
  /** 需删除的项（next 中消失的现有配置） */
  deletes: Array<{ channelType: string; accountId: string }>;
  /** 转换失败被跳过的数量 */
  skipped: number;
};

/**
 * 差异计划：current（Channels 存储现有 bot 配置）→ next（面板新值）
 * 幂等：配置 JSON 相等且启用态不变则跳过；禁用=upsert 保留配置 + disconnect；删除=next 消失项
 */
export function syncPlan(
  current: Array<Record<string, unknown>>,
  next: unknown[],
): SyncPlanResult {
  const result: SyncPlanResult = {
    upserts: [],
    connects: [],
    disconnects: [],
    deletes: [],
    skipped: 0,
  };

  const currentMap = new Map<string, Record<string, unknown>>();
  for (const item of current) {
    const channelType = str(item.channelType) ?? '';
    const accountId = str(item.accountId) ?? '';
    if (channelType && accountId) {
      currentMap.set(keyOf(channelType, accountId), item);
    }
  }

  const nextKeys = new Set<string>();
  for (const raw of next) {
    const converted = botToChannelConfig(raw);
    if (!converted) {
      result.skipped += 1;
      continue;
    }
    const channelType = String(converted.channelType);
    const accountId = String(converted.accountId);
    const key = keyOf(channelType, accountId);
    nextKeys.add(key);

    const existing = currentMap.get(key);
    const unchanged =
      existing !== undefined && JSON.stringify(existing) === JSON.stringify(converted);

    if (!unchanged) {
      result.upserts.push(converted);
    }
    if (converted.enabled === true) {
      if (unchanged && existing?.enabled === true) {
        // info 未变更且已启用：保守跳过 connect（幂等），状态由调用方按需收敛
        continue;
      }
      result.connects.push(key);
    } else {
      result.disconnects.push(key);
    }
  }

  // info next 中消失的现有 bot 配置 → delete（deleteChannelConfig 内部会先 stop，无需重复 disconnect）
  for (const [key, item] of currentMap) {
    if (!nextKeys.has(key)) {
      result.deletes.push({
        channelType: String(item.channelType),
        accountId: String(item.accountId),
      });
    }
  }

  return result;
}
