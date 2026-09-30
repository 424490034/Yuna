/**
 * wechatBotCore — 微信机器人协议纯核心（洋葱圈 Core 层，无 IO 无 Electron 依赖）
 *
 * 职责：协议常量、请求头/请求体构造、入站消息归一化、轮询结果判定。
 * IO（HTTP 调用、二维码 PNG 渲染、账号态落盘）由 wechatBotClient / wechatBotQr / wechatBotStore 承担。
 */

// info ilinkai 服务端点
export const WECHAT_BOT_BASE_URL = 'https://ilinkai.weixin.qq.com';

// info 机器人类型（3 = 微信个人号机器人）
export const WECHAT_BOT_TYPE = '3';

// info 客户端应用标识（随请求头 iLink-App-Id 上报）
export const WECHAT_APP_ID = 'ilink_bot';

// info 客户端版本号（十进制字符串，服务端按数值解析）
export const WECHAT_APP_CLIENT_VERSION = '1000';

// info 自身标识（base_info.bot_agent，UA 语义，仅用于服务端观测与聚合）
export const WECHAT_BOT_AGENT = 'Yuna/1.0';

// info 随本实现一同发布的渠道版本号（base_info.channel_version）
export const WECHAT_CHANNEL_VERSION = '1.0.0';

// info 单个二维码会话有效期（毫秒）
export const WECHAT_QR_TTL_MS = 5 * 60_000;

// info 单次状态轮询超时（毫秒），超时视为仍在等待
export const WECHAT_QR_POLL_TIMEOUT_MS = 35_000;

// info 二维码过期后最大自动刷新次数
export const WECHAT_QR_MAX_REFRESH = 3;

// info 长轮询默认超时（毫秒）；服务端可通过 longpolling_timeout_ms 覆盖
export const WECHAT_LONG_POLL_TIMEOUT_MS = 35_000;

// info 服务端返回的「令牌失效」错误码：命中后必须长时间冷却，勿重试
export const WECHAT_STALE_TOKEN_ERRCODE = -14;

// info 令牌失效后的冷却时长（毫秒）
export const WECHAT_STALE_TOKEN_COOLDOWN_MS = 60 * 60_000;

// info 连续失败达到该次数后进入长退避
export const WECHAT_MAX_CONSECUTIVE_FAILURES = 3;

// info 长退避时长（毫秒）
export const WECHAT_BACKOFF_DELAY_MS = 30_000;

// info 单次失败后的短重试间隔（毫秒）
export const WECHAT_RETRY_DELAY_MS = 2_000;

// info 连续失败时的退避序列（毫秒），按失败次数递增取值
export const WECHAT_RETRY_DELAYS = [1_000, 2_000, 5_000, 10_000, 30_000] as const;

/** 消息条目类型 */
export const WECHAT_ITEM_TEXT = 1;
export const WECHAT_ITEM_IMAGE = 2;
export const WECHAT_ITEM_VOICE = 3;
export const WECHAT_ITEM_FILE = 4;
export const WECHAT_ITEM_VIDEO = 5;

/** 消息发送方类型 */
export const WECHAT_MESSAGE_TYPE_USER = 1;
export const WECHAT_MESSAGE_TYPE_BOT = 2;

/** 消息状态：0=新建 1=生成中 2=完成 */
export const WECHAT_MESSAGE_STATE_FINISH = 2;

/** 输入状态：1=正在输入 2=取消输入 */
export const WECHAT_TYPING_ON = 1;
export const WECHAT_TYPING_OFF = 2;

/** 扫码会话阶段（渲染层据此展示状态） */
export type WechatScanStage =
  | 'waiting'
  | 'scanned'
  | 'confirmed'
  | 'expired'
  | 'cancelled'
  // info 服务端要求用户输入手机端显示的配对数字后才能继续
  | 'need_verifycode'
  // info 配对数字多次输入错误
  | 'verify_code_blocked'
  // info 扫码后服务端要求切换到新主机继续轮询（IDC 重定向）
  | 'redirecting'
  // info 该机器人已绑定到本实例，无需重复登录
  | 'already_connected';

/** 扫码会话状态（对外快照） */
export type WechatScanSnapshot = {
  stage: WechatScanStage;
  /** 二维码 PNG dataURL；等待/已扫码阶段有值，过期后由刷新结果替换 */
  qrDataUrl: string;
  /** 连续扫码失败（过期）次数 */
  refreshCount: number;
  /** 会话是否已结束（成功/取消/超过刷新上限） */
  settled: boolean;
  /** 扫码成功后凭据（仅 confirmed 阶段有值） */
  credentials?: WechatBotCredentials;
};

/** 扫码换取的机器人凭据 */
export type WechatBotCredentials = {
  /** ilink_bot_id，作为渠道 accountId 后缀来源 */
  botId: string;
  /** 访问令牌（后续收发消息的 Bearer） */
  botToken: string;
  /** 服务端点；缺省回落到常量地址 */
  baseUrl: string;
  /** 登录用户标识 */
  userId: string;
};

/** 会话内部态（模块内维护，不外泄） */
export type WechatScanSession = {
  sessionKey: string;
  /** 服务端下发的二维码原始串（渲染为 PNG 用） */
  qrcode: string;
  /** 已渲染的二维码 dataURL */
  qrDataUrl: string;
  startedAt: number;
  baseUrl: string;
  /** 当前轮询基址：服务端下发重定向主机后会变更 */
  currentBaseUrl: string;
  refreshCount: number;
  cancelled: boolean;
  /** 用户提交的配对数字，下次轮询时携带 */
  pendingVerifyCode?: string;
};

/** 服务端二维码响应 */
export type WechatQrResponse = {
  qrcode: string;
  qrcode_img_content: string;
};

/** 服务端轮询响应（协议完整状态集） */
export type WechatQrStatusResponse = {
  status:
    | 'wait'
    | 'scaned'
    | 'confirmed'
    | 'expired'
    // info 扫码后需切换到 redirect_host 继续轮询
    | 'scaned_but_redirect'
    // info 需用户输入手机端显示的配对数字
    | 'need_verifycode'
    // info 配对数字多次输入错误
    | 'verify_code_blocked'
    // info 已绑定到本实例，不签发新凭据
    | 'binded_redirect';
  bot_token?: string;
  ilink_bot_id?: string;
  baseurl?: string;
  ilink_user_id?: string;
  /** IDC 重定向目标主机名 */
  redirect_host?: string;
};

/** 归一化后的入站消息 */
export type WechatInboundText = {
  /** 收件人标识：入站消息的回复必须发回该用户 */
  userId: string;
  /** 会话标识（用于日志与白名单归组，优先级低于 userId） */
  chatId: string;
  messageId: string;
  text: string;
  /**
   * 会话令牌：由服务端逐条下发，必须在后续每次发送时原样回传，否则发送被拒。
   */
  contextToken: string;
  /** 媒体线索描述（CDN 密文需下载解密后才可读，此处仅告知模型存在媒体） */
  mediaHints: string[];
};

// info 宽松对象读取
function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

// info 宽松字符串读取（trim 后空串返回 undefined）
function str(v: unknown): string | undefined {
  if (typeof v !== 'string') {
    return undefined;
  }
  const t = v.trim();
  return t === '' ? undefined : t;
}

/**
 * 构造 X-WECHAT-UIN 请求头值。
 *
 * 服务端要求该头为一个稳定的随机会话标识：取 32 位随机无符号整数，
 * 转十进制字符串后再 base64 编码。必须每次请求重新生成，不可复用。
 */
export function buildWechatUinHeader(randomBytes: Uint8Array): string {
  const view = new DataView(randomBytes.buffer, randomBytes.byteOffset, 4);
  return Buffer.from(String(view.getUint32(0)), 'utf-8').toString('base64');
}

/** 构造无需鉴权的公共请求头（GET 类接口使用） */
export function buildWechatCommonHeaders(): Record<string, string> {
  return {
    'iLink-App-Id': WECHAT_APP_ID,
    'iLink-App-ClientVersion': WECHAT_APP_CLIENT_VERSION,
  };
}

/**
 * 构造带鉴权的 POST 请求头。
 *
 * @param token 访问令牌（为空时仅带公共头，登录前接口使用）
 * @param randomBytes 4 字节随机数（用于 X-WECHAT-UIN）
 */
export function buildWechatAuthHeaders(
  token: string | undefined,
  randomBytes: Uint8Array,
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    AuthorizationType: 'ilink_bot_token',
    'X-WECHAT-UIN': buildWechatUinHeader(randomBytes),
    ...buildWechatCommonHeaders(),
  };
  const trimmed = (token ?? '').trim();
  if (trimmed !== '') {
    headers.Authorization = `Bearer ${trimmed}`;
  }
  return headers;
}

/** 构造随每个 CGI 请求上报的 base_info */
export function buildWechatBaseInfo(): Record<string, unknown> {
  return {
    channel_version: WECHAT_CHANNEL_VERSION,
    bot_agent: WECHAT_BOT_AGENT,
  };
}

/** 构造发往 ilinkapi 的消息体（单条文本） */
export function buildWechatTextSendBody(args: {
  /** 收件人用户 id（必须为入站消息的 from_user_id） */
  toUserId: string;
  text: string;
  clientId: string;
  /** 会话令牌：入站消息下发，必须原样回传 */
  contextToken?: string;
  /** 本次运行标识，用于串联同一次问答的进度消息 */
  runId?: string;
}): Record<string, unknown> {
  const msg: Record<string, unknown> = {
    from_user_id: '',
    to_user_id: args.toUserId,
    client_id: args.clientId,
    message_type: WECHAT_MESSAGE_TYPE_BOT,
    // info 缺该字段时服务端会视为消息未完成而不投递
    message_state: WECHAT_MESSAGE_STATE_FINISH,
    item_list: [{ type: WECHAT_ITEM_TEXT, text_item: { text: args.text } }],
  };
  if (args.contextToken) {
    msg.context_token = args.contextToken;
  }
  if (args.runId) {
    msg.run_id = args.runId;
  }
  return { msg, base_info: buildWechatBaseInfo() };
}

/** 构造 getUpdates 长轮询请求体 */
export function buildWechatGetUpdatesBody(getUpdatesBuf: string): Record<string, unknown> {
  return {
    get_updates_buf: getUpdatesBuf,
    base_info: buildWechatBaseInfo(),
  };
}

/** 构造输入状态请求体 */
export function buildWechatTypingBody(args: {
  userId: string;
  typingTicket: string;
  /** 1=正在输入 2=取消输入 */
  status: number;
}): Record<string, unknown> {
  return {
    ilink_user_id: args.userId,
    typing_ticket: args.typingTicket,
    status: args.status,
    base_info: buildWechatBaseInfo(),
  };
}

/** 构造查询用户维度配置请求体（返回 typing_ticket） */
export function buildWechatGetConfigBody(args: {
  userId: string;
  contextToken?: string;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    ilink_user_id: args.userId,
    base_info: buildWechatBaseInfo(),
  };
  if (args.contextToken) {
    body.context_token = args.contextToken;
  }
  return body;
}

/** 新建扫码会话 */
export function createWechatScanSession(args: {
  sessionKey: string;
  qr: WechatQrResponse;
  qrDataUrl: string;
  baseUrl: string;
  now: number;
}): WechatScanSession {
  return {
    sessionKey: args.sessionKey,
    qrcode: args.qr.qrcode,
    qrDataUrl: args.qrDataUrl,
    startedAt: args.now,
    baseUrl: args.baseUrl,
    currentBaseUrl: args.baseUrl,
    refreshCount: 1,
    cancelled: false,
  };
}

/**
 * 构造取二维码的请求体。
 *
 * `local_token_list` 告知服务端本机已登录的账号，服务端据此判断
 * 是否返回「已绑定」而非签发新凭据。取**最近** 10 个（列表尾部为最新）。
 */
export function buildWechatQrBody(localTokens: string[]): Record<string, unknown> {
  return {
    local_token_list: localTokens
      .map((token) => token.trim())
      .filter((token) => token !== '')
      .slice(-10),
  };
}

/**
 * 构造扫码状态轮询地址。
 *
 * @param qrcode 二维码串
 * @param verifyCode 用户输入的配对数字（可选，服务端要求时携带）
 */
export function buildWechatQrStatusUrl(baseUrl: string, qrcode: string, verifyCode?: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const url = new URL(`ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`, base);
  if (verifyCode && verifyCode.trim() !== '') {
    url.searchParams.set('verify_code', verifyCode.trim());
  }
  return url.toString();
}

/** 会话是否已过期（超过 TTL） */
export function isWechatScanExpired(session: WechatScanSession, now: number): boolean {
  return now - session.startedAt >= WECHAT_QR_TTL_MS;
}

/** 会话是否仍可复用（未取消、未超时、有二维码） */
export function isWechatScanReusable(session: WechatScanSession, now: number): boolean {
  return !session.cancelled && !isWechatScanExpired(session, now) && session.qrDataUrl !== '';
}

/**
 * 判定轮询响应 → 新阶段与后续动作。
 *
 * 覆盖协议全部 7 种状态：
 * - `wait` / `scaned`：保持当前二维码
 * - `need_verifycode`：等待用户输入手机端配对数字
 * - `scaned_but_redirect`：切换轮询主机后续拉
 * - `expired` / `verify_code_blocked`：刷新次数 +1，超过上限则结束
 * - `binded_redirect`：已绑定本实例，按「已连接」结束（不视为失败）
 * - `confirmed`：校验必需字段后签发凭据
 */
export function resolveWechatScanTransition(
  session: WechatScanSession,
  status: WechatQrStatusResponse,
): {
  stage: WechatScanStage;
  needRefresh: boolean;
  settled: boolean;
  /** 需切换到的新轮询基址（IDC 重定向） */
  redirectBaseUrl?: string;
  credentials?: WechatBotCredentials;
} {
  switch (status.status) {
    case 'wait':
      return { stage: 'waiting', needRefresh: false, settled: false };

    case 'scaned':
      // info 携带配对数字且返回 scaned 说明数字已被接受，清除暂存
      if (session.pendingVerifyCode) {
        session.pendingVerifyCode = undefined;
      }
      return { stage: 'scanned', needRefresh: false, settled: false };

    case 'need_verifycode':
      // info 服务端要求用户提供配对数字，未提供则无法继续
      return { stage: 'need_verifycode', needRefresh: false, settled: false };

    case 'scaned_but_redirect': {
      const host = (status.redirect_host ?? '').trim();
      if (host === '') {
        // info 缺目标主机时保持当前地址继续轮询，避免直接失败
        return { stage: 'scanned', needRefresh: false, settled: false };
      }
      return {
        stage: 'redirecting',
        needRefresh: false,
        settled: false,
        redirectBaseUrl: `https://${host}`,
      };
    }

    case 'binded_redirect':
      // info 已绑定到本实例：服务端不签发新凭据，本地凭据仍有效
      return { stage: 'already_connected', needRefresh: false, settled: true };

    case 'expired':
    case 'verify_code_blocked': {
      // info 配对数字错误次数过多时服务端不再复用该码，按过期处理
      session.pendingVerifyCode = undefined;
      const nextCount = session.refreshCount + 1;
      if (nextCount > WECHAT_QR_MAX_REFRESH) {
        return { stage: 'expired', needRefresh: false, settled: true };
      }
      return { stage: 'expired', needRefresh: true, settled: false };
    }

    case 'confirmed': {
      const botId = (status.ilink_bot_id ?? '').trim();
      const botToken = (status.bot_token ?? '').trim();
      if (botId === '' || botToken === '') {
        // info 服务端未返回必需凭据：视为会话失败，不写入任何登录态
        return { stage: 'expired', needRefresh: false, settled: true };
      }
      return {
        stage: 'confirmed',
        needRefresh: false,
        settled: true,
        credentials: {
          botId,
          botToken,
          baseUrl: (status.baseurl ?? '').trim() || WECHAT_BOT_BASE_URL,
          userId: (status.ilink_user_id ?? '').trim(),
        },
      };
    }

    default:
      return { stage: 'waiting', needRefresh: false, settled: false };
  }
}

/** 生成对外快照 */
export function buildWechatScanSnapshot(session: WechatScanSession): WechatScanSnapshot {
  return {
    stage: session.refreshCount > WECHAT_QR_MAX_REFRESH ? 'expired' : 'waiting',
    qrDataUrl: session.qrDataUrl,
    refreshCount: session.refreshCount,
    settled: session.cancelled,
  };
}

/**
 * 提取本机已登录账号的访问令牌列表（供取二维码时上报）。
 *
 * 服务端据此判断目标机器人是否已绑定本实例，从而返回 `binded_redirect`
 * 而非重复签发凭据。最多上报最近 10 个。
 */
export async function collectLocalBotTokens(
  loadAccounts: () => Promise<Array<{ token?: string }>>,
): Promise<string[]> {
  try {
    const accounts = await loadAccounts();
    return accounts
      .map((item) => (item.token ?? '').trim())
      .filter((token) => token !== '')
      .slice(-10);
  } catch {
    // info 账号态不可读不影响取码（服务端仅据此做已绑定判定）
    return [];
  }
}

/** 长轮询响应（协议完整形状） */
export type WechatGetUpdatesResponse = {
  ret?: number;
  /** 业务错误码（如 -14 = 令牌失效），与 ret 任一非 0 均视为失败 */
  errcode?: number;
  errmsg?: string;
  msgs?: unknown[];
  /** 增量游标：必须落盘，重启后据此续拉，否则会重复或漏收消息 */
  get_updates_buf?: string;
  /** 服务端建议的下一轮长轮询超时 */
  longpolling_timeout_ms?: number;
};

/** 长轮询失败分类 */
export type WechatPollFailure = {
  /** 令牌失效：必须长时间冷却，切勿重试 */
  staleToken: boolean;
  /** 是否需要退避重试（令牌失效时为 false，改为冷却） */
  shouldRetry: boolean;
  /** 建议的等待时长（毫秒） */
  waitMs: number;
  /** 可读原因 */
  reason: string;
};

/**
 * 判定长轮询响应的失败类型。
 *
 * @param response 服务端响应
 * @param consecutiveFailures 已连续失败次数（用于退避升级）
 * @param staleRemainingMs 令牌失效冷却剩余时长（毫秒）
 */
export function classifyWechatPollFailure(args: {
  response: WechatGetUpdatesResponse;
  consecutiveFailures: number;
  staleRemainingMs: number;
}): WechatPollFailure | null {
  const { response, consecutiveFailures, staleRemainingMs } = args;
  const ret = Number(response.ret ?? 0);
  const errcode = Number(response.errcode ?? 0);
  if (ret === 0 && errcode === 0) {
    return null;
  }
  const reason = `ret=${ret} errcode=${errcode} errmsg=${String(response.errmsg ?? '')}`;

  // info 令牌失效：立即重试会持续触发风控，必须冷却到冷却期结束
  if (errcode === WECHAT_STALE_TOKEN_ERRCODE || ret === WECHAT_STALE_TOKEN_ERRCODE) {
    return {
      staleToken: true,
      shouldRetry: false,
      waitMs: Math.max(staleRemainingMs, WECHAT_RETRY_DELAY_MS),
      reason: `令牌失效（${reason}）`,
    };
  }

  // info 连续失败达上限后转长退避，避免高频空转
  if (consecutiveFailures >= WECHAT_MAX_CONSECUTIVE_FAILURES) {
    return { staleToken: false, shouldRetry: true, waitMs: WECHAT_BACKOFF_DELAY_MS, reason };
  }
  return { staleToken: false, shouldRetry: true, waitMs: WECHAT_RETRY_DELAY_MS, reason };
}

/**
 * 采纳服务端建议的下一轮长轮询超时。
 * 服务端未给出或给出非法值时保持当前值。
 */
export function resolveWechatNextPollTimeout(
  response: WechatGetUpdatesResponse,
  current: number,
): number {
  const suggested = Number(response.longpolling_timeout_ms ?? 0);
  if (!Number.isFinite(suggested) || suggested <= 0) {
    return current;
  }
  // info 上限保护：服务端异常值不应让单次请求无限挂起
  return Math.min(suggested, 120_000);
}

/**
 * 归一化入站消息条目。
 *
 * 关键约定：
 * 1. 回复必须发回 `from_user_id`（服务端按该字段路由），不能用 session_id/group_id 替代
 * 2. `context_token` 逐条下发，必须随后续发送原样回传
 * 3. 语音条目自带 `voice_item.text`（服务端已转写），可直接作为正文
 * 4. 媒体密文需下载解密后才可读，此处仅产出线索描述，不透传不可解密的 URL
 */
export function normalizeWechatInboundMessage(raw: unknown): WechatInboundText | null {
  const msg = obj(raw) as {
    message_id?: number;
    seq?: number;
    from_user_id?: string;
    session_id?: string;
    group_id?: string;
    message_type?: number;
    context_token?: string;
    item_list?: Array<{
      type?: number;
      msg_id?: string;
      ref_msg?: { title?: string; message_item?: unknown };
      text_item?: { text?: string };
      image_item?: { file_name?: string };
      voice_item?: { text?: string; playtime?: number };
      file_item?: { file_name?: string };
      video_item?: unknown;
    }>;
  };

  const userId = str(msg.from_user_id);
  if (!userId) {
    return null;
  }
  // info 消息类型 1 = 用户发送（2 = 机器人自身回显，过滤以避免自问自答）
  if (msg.message_type !== undefined && msg.message_type !== WECHAT_MESSAGE_TYPE_USER) {
    return null;
  }

  const texts: string[] = [];
  const mediaHints: string[] = [];
  for (const item of msg.item_list ?? []) {
    if (item.type === WECHAT_ITEM_TEXT) {
      const text = str(item.text_item?.text);
      if (text) {
        // info 引用消息：把被引用内容前置为上下文，便于模型理解「回复这条」
        const refTitle = str(item.ref_msg?.title);
        if (refTitle) {
          texts.push(`[引用: ${refTitle}]\n${text}`);
        } else {
          texts.push(text);
        }
      }
      continue;
    }
    if (item.type === WECHAT_ITEM_VOICE) {
      // info 语音已由服务端转写为文本，优先采用；无转写时仅提示存在语音
      const spoken = str(item.voice_item?.text);
      if (spoken) {
        texts.push(spoken);
      } else {
        mediaHints.push(`${WECHAT_MEDIA_LABEL[WECHAT_ITEM_VOICE]}（未提供转写文本）`);
      }
      continue;
    }
    const label = WECHAT_MEDIA_LABEL[item.type as number];
    if (!label) {
      continue;
    }
    if (item.type === WECHAT_ITEM_FILE) {
      const name = str(item.file_item?.file_name);
      mediaHints.push(`${label}${name ? `: ${name}` : ''}`);
      continue;
    }
    mediaHints.push(label);
  }

  // info 媒体线索追加为独立文本行，让模型明确知道用户发了不可读媒体
  if (mediaHints.length > 0) {
    texts.push(`[用户发送了 ${mediaHints.length} 个媒体: ${mediaHints.join('、')}（内容需加密传输，当前无法直接读取）]`);
  }
  if (texts.length === 0) {
    return null;
  }

  return {
    userId,
    chatId: str(msg.session_id) ?? str(msg.group_id) ?? userId,
    messageId: String(msg.message_id ?? msg.seq ?? '') || `${userId}-${Date.now()}`,
    text: texts.join('\n'),
    contextToken: str(msg.context_token) ?? '',
    mediaHints,
  };
}

/** 媒体类型 → 中文标签（用于生成用户可读的线索描述） */
const WECHAT_MEDIA_LABEL: Record<number, string> = {
  [WECHAT_ITEM_IMAGE]: '图片',
  [WECHAT_ITEM_VIDEO]: '视频',
  [WECHAT_ITEM_FILE]: '文件',
  [WECHAT_ITEM_VOICE]: '语音',
};
