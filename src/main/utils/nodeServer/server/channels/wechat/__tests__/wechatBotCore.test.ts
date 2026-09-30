/**
 * wechatBotCore.test — 微信机器人协议核心测试
 *
 * 覆盖：扫码会话生命周期、轮询状态迁移、请求头/请求体构造、
 * 入站消息归一化（语音转写/引用/媒体线索/自身消息过滤）、轮询失败分类与动态超时。
 */
import {
  buildWechatAuthHeaders,
  buildWechatBaseInfo,
  buildWechatCommonHeaders,
  buildWechatGetConfigBody,
  buildWechatGetUpdatesBody,
  buildWechatQrBody,
  buildWechatQrStatusUrl,
  buildWechatTextSendBody,
  buildWechatTypingBody,
  buildWechatUinHeader,
  classifyWechatPollFailure,
  collectLocalBotTokens,
  createWechatScanSession,
  isWechatScanExpired,
  isWechatScanReusable,
  normalizeWechatInboundMessage,
  resolveWechatNextPollTimeout,
  resolveWechatScanTransition,
  WECHAT_BOT_BASE_URL,
  WECHAT_ITEM_FILE,
  WECHAT_ITEM_IMAGE,
  WECHAT_ITEM_TEXT,
  WECHAT_ITEM_VOICE,
  WECHAT_MESSAGE_STATE_FINISH,
  WECHAT_MESSAGE_TYPE_BOT,
  WECHAT_QR_MAX_REFRESH,
  WECHAT_QR_TTL_MS,
  WECHAT_RETRY_DELAY_MS,
  WECHAT_STALE_TOKEN_COOLDOWN_MS,
  WECHAT_STALE_TOKEN_ERRCODE,
} from '../wechatBotCore';

/** 构造一个扫码会话 */
function makeSession(overrides: { refreshCount?: number } = {}) {
  const session = createWechatScanSession({
    sessionKey: 'k1',
    qr: { qrcode: 'qr-raw', qrcode_img_content: 'https://scan/img' },
    qrDataUrl: 'data:image/png;base64,AAA',
    baseUrl: WECHAT_BOT_BASE_URL,
    now: 1_000,
  });
  if (overrides.refreshCount !== undefined) {
    session.refreshCount = overrides.refreshCount;
  }
  return session;
}

describe('扫码会话生命周期', () => {
  it('新建会话记录初始刷新次数为 1', () => {
    const session = makeSession();
    expect(session.refreshCount).toBe(1);
    expect(session.cancelled).toBe(false);
  });

  it('TTL 内可复用，超时后过期', () => {
    const session = makeSession();
    expect(isWechatScanExpired(session, 1_000 + WECHAT_QR_TTL_MS - 1)).toBe(false);
    expect(isWechatScanReusable(session, 1_000 + WECHAT_QR_TTL_MS - 1)).toBe(true);
    expect(isWechatScanExpired(session, 1_000 + WECHAT_QR_TTL_MS)).toBe(true);
    expect(isWechatScanReusable(session, 1_000 + WECHAT_QR_TTL_MS)).toBe(false);
  });

  it('已取消或无二维码的会话不可复用', () => {
    const cancelled = makeSession();
    cancelled.cancelled = true;
    expect(isWechatScanReusable(cancelled, 1_000)).toBe(false);
    const noQr = makeSession();
    noQr.qrDataUrl = '';
    expect(isWechatScanReusable(noQr, 1_000)).toBe(false);
  });
});

describe('扫码轮询状态迁移（覆盖协议全部 7 种状态）', () => {
  it('wait 保持等待', () => {
    expect(resolveWechatScanTransition(makeSession(), { status: 'wait' })).toEqual({
      stage: 'waiting',
      needRefresh: false,
      settled: false,
    });
  });

  it('scaned 进入已扫码态并清除已提交的配对数字', () => {
    const session = makeSession();
    session.pendingVerifyCode = '1234';
    const r = resolveWechatScanTransition(session, { status: 'scaned' });
    expect(r).toEqual({ stage: 'scanned', needRefresh: false, settled: false });
    // info 服务端接受配对数字后不应重复携带
    expect(session.pendingVerifyCode).toBeUndefined();
  });

  it('need_verifycode 等待用户输入配对数字（不结束会话）', () => {
    // info 未提供该数字时登录无法继续，不能按失败处理
    expect(resolveWechatScanTransition(makeSession(), { status: 'need_verifycode' })).toEqual({
      stage: 'need_verifycode',
      needRefresh: false,
      settled: false,
    });
  });

  it('scaned_but_redirect 返回新轮询基址', () => {
    const r = resolveWechatScanTransition(makeSession(), {
      status: 'scaned_but_redirect',
      redirect_host: 'sh.ilinkai.weixin.qq.com',
    });
    // info IDC 重定向：忽略则登录永远无法完成
    expect(r.redirectBaseUrl).toBe('https://sh.ilinkai.weixin.qq.com');
    expect(r.settled).toBe(false);
  });

  it('scaned_but_redirect 缺主机时保持当前地址（不失败）', () => {
    const r = resolveWechatScanTransition(makeSession(), { status: 'scaned_but_redirect' });
    expect(r.redirectBaseUrl).toBeUndefined();
    expect(r.stage).toBe('scanned');
  });

  it('binded_redirect 视为已连接并结束（不视为失败）', () => {
    const r = resolveWechatScanTransition(makeSession(), { status: 'binded_redirect' });
    // info 已绑定本实例时服务端不签发新凭据，本地凭据仍有效
    expect(r).toEqual({ stage: 'already_connected', needRefresh: false, settled: true });
    expect(r.credentials).toBeUndefined();
  });

  it('expired 需刷新；超过上限则结束', () => {
    expect(resolveWechatScanTransition(makeSession(), { status: 'expired' })).toEqual({
      stage: 'expired',
      needRefresh: true,
      settled: false,
    });
    expect(
      resolveWechatScanTransition(makeSession({ refreshCount: WECHAT_QR_MAX_REFRESH }), {
        status: 'expired',
      }),
    ).toEqual({ stage: 'expired', needRefresh: false, settled: true });
  });

  it('verify_code_blocked 按过期处理并清空配对数字', () => {
    const session = makeSession();
    session.pendingVerifyCode = '9999';
    const r = resolveWechatScanTransition(session, { status: 'verify_code_blocked' });
    expect(r).toEqual({ stage: 'expired', needRefresh: true, settled: false });
    expect(session.pendingVerifyCode).toBeUndefined();
  });

  it('confirmed 凭据齐全返回凭据并结束', () => {
    const r = resolveWechatScanTransition(makeSession(), {
      status: 'confirmed',
      ilink_bot_id: 'wxid_bot1',
      bot_token: 'tok-1',
      baseurl: 'https://ilinkai.weixin.qq.com',
      ilink_user_id: 'u-1',
    });
    expect(r.stage).toBe('confirmed');
    expect(r.settled).toBe(true);
    expect(r.credentials).toEqual({
      botId: 'wxid_bot1',
      botToken: 'tok-1',
      baseUrl: 'https://ilinkai.weixin.qq.com',
      userId: 'u-1',
    });
  });

  it.each([
    ['缺 bot_token', { ilink_bot_id: 'b1' }],
    ['缺 ilink_bot_id', { bot_token: 't1' }],
    ['空白 bot_id', { ilink_bot_id: '   ', bot_token: 't1' }],
  ])('confirmed %s 视为失败且不返回凭据', (_label, payload) => {
    const r = resolveWechatScanTransition(makeSession(), {
      status: 'confirmed',
      ...payload,
    });
    expect(r.credentials).toBeUndefined();
    expect(r.settled).toBe(true);
  });

  it('confirmed 无 baseurl 回落默认服务地址', () => {
    const r = resolveWechatScanTransition(makeSession(), {
      status: 'confirmed',
      ilink_bot_id: 'b1',
      bot_token: 't1',
    });
    expect(r.credentials?.baseUrl).toBe(WECHAT_BOT_BASE_URL);
  });
});

describe('扫码请求构造', () => {
  it('取码请求体上报本机已登录令牌（最多 10 个）', () => {
    // info 服务端据此判定目标机器人是否已绑定本实例
    const tokens = Array.from({ length: 15 }, (_, i) => `tok-${i}`);
    expect(buildWechatQrBody(tokens).local_token_list).toHaveLength(10);
    expect(buildWechatQrBody(tokens).local_token_list).toEqual(tokens.slice(-10));
  });

  it('取码请求体过滤空白串', () => {
    expect(buildWechatQrBody(['a', '', '  ', 'b']).local_token_list).toEqual(['a', 'b']);
    expect(buildWechatQrBody([]).local_token_list).toEqual([]);
  });

  it('状态轮询地址含 qrcode', () => {
    const url = buildWechatQrStatusUrl('https://ilinkai.weixin.qq.com', 'qr 1');
    expect(url).toContain('ilink/bot/get_qrcode_status?qrcode=qr%201');
  });

  it('携带配对数字时加入 verify_code 参数', () => {
    const url = buildWechatQrStatusUrl('https://x.com', 'q', '123456');
    expect(url).toContain('verify_code=123456');
  });

  it('配对数字为空白时省略该参数', () => {
    expect(buildWechatQrStatusUrl('https://x.com', 'q', '   ')).not.toContain('verify_code');
    expect(buildWechatQrStatusUrl('https://x.com', 'q')).not.toContain('verify_code');
  });

  it('基址末尾斜杠不会产生双斜杠', () => {
    expect(buildWechatQrStatusUrl('https://x.com/', 'q')).toContain('https://x.com/ilink/bot/');
  });
});

describe('本机令牌采集', () => {
  it('取最近 10 个非空令牌', async () => {
    const accounts = Array.from({ length: 12 }, (_, i) => ({ token: `t${i}` }));
    expect(await collectLocalBotTokens(async () => accounts)).toHaveLength(10);
  });

  it('账号态不可读时返回空列表（不阻断取码）', async () => {
    const tokens = await collectLocalBotTokens(async () => {
      throw new Error('read failed');
    });
    expect(tokens).toEqual([]);
  });

  it('过滤空令牌', async () => {
    const tokens = await collectLocalBotTokens(async () => [
      { token: 'a' },
      { token: '  ' },
      { token: '' },
      { token: 'b' },
    ]);
    expect(tokens).toEqual(['a', 'b']);
  });
});

describe('请求头构造', () => {
  it('X-WECHAT-UIN 为随机 32 位无符号整数十进制的 base64', () => {
    const header = buildWechatUinHeader(Uint8Array.from([0, 0, 0, 1]));
    expect(Buffer.from(header, 'base64').toString('utf-8')).toBe('1');
    const max = buildWechatUinHeader(Uint8Array.from([255, 255, 255, 255]));
    expect(Buffer.from(max, 'base64').toString('utf-8')).toBe('4294967295');
  });

  it('公共头含 App-Id 与数字版 ClientVersion', () => {
    const headers = buildWechatCommonHeaders();
    expect(headers['iLink-App-Id']).toBeTruthy();
    // info 版本号必须是纯数字，服务端按数值解析
    expect(headers['iLink-App-ClientVersion']).toMatch(/^\d+$/);
  });

  it('带令牌时附加 Bearer 头', () => {
    const headers = buildWechatAuthHeaders('tok-1', new Uint8Array(4));
    expect(headers.Authorization).toBe('Bearer tok-1');
    expect(headers.AuthorizationType).toBe('ilink_bot_token');
    expect(headers['X-WECHAT-UIN']).toBeTruthy();
  });

  it('令牌为空或空白时不带 Authorization', () => {
    expect(buildWechatAuthHeaders('', new Uint8Array(4)).Authorization).toBeUndefined();
    expect(buildWechatAuthHeaders('  ', new Uint8Array(4)).Authorization).toBeUndefined();
    expect(buildWechatAuthHeaders(undefined, new Uint8Array(4)).Authorization).toBeUndefined();
  });
});

describe('请求体构造', () => {
  it('base_info 含渠道版本与自身标识', () => {
    const baseInfo = buildWechatBaseInfo();
    expect(typeof baseInfo.channel_version).toBe('string');
    expect(typeof baseInfo.bot_agent).toBe('string');
  });

  it('发送体含完成状态与收件人', () => {
    const body = buildWechatTextSendBody({
      toUserId: 'u-1',
      text: '回复',
      clientId: 'c-1',
    });
    const msg = (body as { msg: Record<string, unknown> }).msg;
    expect(msg.to_user_id).toBe('u-1');
    expect(msg.from_user_id).toBe('');
    expect(msg.client_id).toBe('c-1');
    expect(msg.message_type).toBe(WECHAT_MESSAGE_TYPE_BOT);
    // info 缺 message_state 时服务端视为消息未完成而不投递
    expect(msg.message_state).toBe(WECHAT_MESSAGE_STATE_FINISH);
    expect(body).toHaveProperty('base_info');
    const items = msg.item_list as Array<{ type: number; text_item: { text: string } }>;
    expect(items[0].type).toBe(WECHAT_ITEM_TEXT);
    expect(items[0].text_item.text).toBe('回复');
  });

  it('发送体回传会话令牌与运行标识', () => {
    const body = buildWechatTextSendBody({
      toUserId: 'u-1',
      text: 'x',
      clientId: 'c',
      contextToken: 'ctx-1',
      runId: 'run-1',
    });
    const msg = (body as { msg: Record<string, unknown> }).msg;
    // info 会话令牌必须原样回传，否则发送被拒
    expect(msg.context_token).toBe('ctx-1');
    expect(msg.run_id).toBe('run-1');
  });

  it('无令牌与运行标识时不写入空键', () => {
    const body = buildWechatTextSendBody({ toUserId: 'u', text: 'x', clientId: 'c' });
    const msg = (body as { msg: Record<string, unknown> }).msg;
    expect(msg).not.toHaveProperty('context_token');
    expect(msg).not.toHaveProperty('run_id');
  });

  it('getUpdates 体含游标与 base_info', () => {
    const body = buildWechatGetUpdatesBody('buf-1');
    expect(body.get_updates_buf).toBe('buf-1');
    expect(body).toHaveProperty('base_info');
    expect(buildWechatGetUpdatesBody('').get_updates_buf).toBe('');
  });

  it('输入状态体含票据与状态码', () => {
    const body = buildWechatTypingBody({ userId: 'u', typingTicket: 'tk', status: 1 });
    expect(body.ilink_user_id).toBe('u');
    expect(body.typing_ticket).toBe('tk');
    expect(body.status).toBe(1);
  });

  it('查询配置体含用户 id，有令牌时携带', () => {
    expect(buildWechatGetConfigBody({ userId: 'u' })).not.toHaveProperty('context_token');
    expect(buildWechatGetConfigBody({ userId: 'u', contextToken: 'c' }).context_token).toBe('c');
  });
});

describe('入站消息归一化', () => {
  it('文本消息：回复地址取发起方用户 id', () => {
    const r = normalizeWechatInboundMessage({
      message_id: 100,
      from_user_id: 'u-1',
      message_type: 1,
      context_token: 'ctx-1',
      item_list: [{ type: WECHAT_ITEM_TEXT, text_item: { text: '你好' } }],
    });
    // info 服务端按 from_user_id 路由回复，用 session_id 会发错人
    expect(r?.userId).toBe('u-1');
    expect(r?.chatId).toBe('u-1');
    expect(r?.text).toBe('你好');
    expect(r?.contextToken).toBe('ctx-1');
  });

  it('session_id 仅用于归组，不作为回复地址', () => {
    const r = normalizeWechatInboundMessage({
      message_id: 1,
      from_user_id: 'u-1',
      session_id: 'sess-9',
      item_list: [{ type: WECHAT_ITEM_TEXT, text_item: { text: 'x' } }],
    });
    expect(r?.userId).toBe('u-1');
    expect(r?.chatId).toBe('sess-9');
  });

  it('缺 context_token 时为空串（不报错）', () => {
    const r = normalizeWechatInboundMessage({
      from_user_id: 'u',
      item_list: [{ type: WECHAT_ITEM_TEXT, text_item: { text: 'x' } }],
    });
    expect(r?.contextToken).toBe('');
  });

  it('多条文本按行合并', () => {
    const r = normalizeWechatInboundMessage({
      from_user_id: 'u',
      item_list: [
        { type: WECHAT_ITEM_TEXT, text_item: { text: 'A' } },
        { type: WECHAT_ITEM_TEXT, text_item: { text: 'B' } },
      ],
    });
    expect(r?.text).toBe('A\nB');
  });

  it('引用消息把被引用摘要前置', () => {
    const r = normalizeWechatInboundMessage({
      from_user_id: 'u',
      item_list: [
        {
          type: WECHAT_ITEM_TEXT,
          text_item: { text: '同意' },
          ref_msg: { title: '上一条消息内容' },
        },
      ],
    });
    expect(r?.text).toContain('[引用: 上一条消息内容]');
    expect(r?.text).toContain('同意');
  });

  it('语音转写文本直接作为正文', () => {
    const r = normalizeWechatInboundMessage({
      from_user_id: 'u',
      item_list: [{ type: WECHAT_ITEM_VOICE, voice_item: { text: '今天天气' } }],
    });
    // info 服务端已转写，直接可用而非丢弃
    expect(r?.text).toBe('今天天气');
    expect(r?.mediaHints).toEqual([]);
  });

  it('无转写的语音产出线索而非丢弃整条消息', () => {
    const r = normalizeWechatInboundMessage({
      from_user_id: 'u',
      item_list: [{ type: WECHAT_ITEM_VOICE, voice_item: { playtime: 3000 } }],
    });
    expect(r?.text).toContain('语音');
    expect(r?.mediaHints.length).toBe(1);
  });

  it('图片产出线索且不透传不可解密的 URL', () => {
    const r = normalizeWechatInboundMessage({
      from_user_id: 'u',
      item_list: [
        {
          type: WECHAT_ITEM_IMAGE,
          image_item: { media: { full_url: 'https://cdn/enc', encrypt_query_param: 'q' } },
        },
      ],
    });
    expect(r?.mediaHints).toEqual(['图片']);
    // info CDN 内容为密文，直传 URL 会让模型拿到不可用资源
    expect(r?.text).not.toContain('https://cdn/enc');
  });

  it('文件线索含文件名', () => {
    const r = normalizeWechatInboundMessage({
      from_user_id: 'u',
      item_list: [{ type: WECHAT_ITEM_FILE, file_item: { file_name: 'report.pdf' } }],
    });
    expect(r?.mediaHints).toEqual(['文件: report.pdf']);
  });

  it('机器人自身消息被过滤（避免自问自答）', () => {
    expect(
      normalizeWechatInboundMessage({
        from_user_id: 'bot',
        message_type: 2,
        item_list: [{ type: WECHAT_ITEM_TEXT, text_item: { text: '回声' } }],
      }),
    ).toBeNull();
  });

  it.each([
    ['缺发起方 id', { item_list: [{ type: WECHAT_ITEM_TEXT, text_item: { text: 'x' } }] }],
    ['无条目', { from_user_id: 'u', item_list: [] }],
    ['空文本', { from_user_id: 'u', item_list: [{ type: WECHAT_ITEM_TEXT, text_item: { text: '  ' } }] }],
    ['非对象', 'not-object'],
    ['null', null],
    ['undefined', undefined],
  ])('%s 不入站', (_label, payload) => {
    expect(normalizeWechatInboundMessage(payload)).toBeNull();
  });

  it('缺 message_id 时生成兜底标识', () => {
    const r = normalizeWechatInboundMessage({
      from_user_id: 'u',
      item_list: [{ type: WECHAT_ITEM_TEXT, text_item: { text: 'x' } }],
    });
    expect(r?.messageId).toBeTruthy();
  });
});

describe('轮询失败分类', () => {
  it('ret 与 errcode 均为 0 视为成功', () => {
    expect(
      classifyWechatPollFailure({ response: { ret: 0, errcode: 0 }, consecutiveFailures: 0, staleRemainingMs: 0 }),
    ).toBeNull();
    expect(
      classifyWechatPollFailure({ response: {}, consecutiveFailures: 0, staleRemainingMs: 0 }),
    ).toBeNull();
  });

  it('仅 errcode 非 0 也判为失败', () => {
    const r = classifyWechatPollFailure({
      response: { errcode: -5 },
      consecutiveFailures: 1,
      staleRemainingMs: 0,
    });
    expect(r?.shouldRetry).toBe(true);
  });

  it('-14 令牌失效：进入冷却且不立即重试', () => {
    const r = classifyWechatPollFailure({
      response: { errcode: WECHAT_STALE_TOKEN_ERRCODE },
      consecutiveFailures: 1,
      staleRemainingMs: 60_000,
    });
    expect(r?.staleToken).toBe(true);
    // info 立即重试会持续触发风控
    expect(r?.shouldRetry).toBe(false);
    expect(r?.waitMs).toBe(60_000);
  });

  it('冷却剩余时间过短时兜底到基础重试间隔', () => {
    const r = classifyWechatPollFailure({
      response: { errcode: WECHAT_STALE_TOKEN_ERRCODE },
      consecutiveFailures: 1,
      staleRemainingMs: 10,
    });
    expect(r?.waitMs).toBe(WECHAT_RETRY_DELAY_MS);
  });

  it('ret 命中 -14 同样识别为令牌失效', () => {
    const r = classifyWechatPollFailure({
      response: { ret: WECHAT_STALE_TOKEN_ERRCODE },
      consecutiveFailures: 1,
      staleRemainingMs: WECHAT_STALE_TOKEN_COOLDOWN_MS,
    });
    expect(r?.staleToken).toBe(true);
    expect(r?.waitMs).toBe(WECHAT_STALE_TOKEN_COOLDOWN_MS);
  });

  it('连续失败达上限后转长退避', () => {
    const r = classifyWechatPollFailure({
      response: { ret: 1 },
      consecutiveFailures: 3,
      staleRemainingMs: 0,
    });
    expect(r?.waitMs).toBeGreaterThan(WECHAT_RETRY_DELAY_MS);
  });

  it('未达上限用短重试间隔', () => {
    const r = classifyWechatPollFailure({
      response: { ret: 1 },
      consecutiveFailures: 1,
      staleRemainingMs: 0,
    });
    expect(r?.waitMs).toBe(WECHAT_RETRY_DELAY_MS);
  });
});

describe('动态长轮询超时', () => {
  it('采纳服务端建议值', () => {
    expect(resolveWechatNextPollTimeout({ longpolling_timeout_ms: 20_000 }, 35_000)).toBe(20_000);
  });

  it.each([
    ['未给出', {}],
    ['零值', { longpolling_timeout_ms: 0 }],
    ['负值', { longpolling_timeout_ms: -1 }],
    ['非数字', { longpolling_timeout_ms: Number.NaN }],
  ])('%s 保持当前值', (_label, patch) => {
    expect(resolveWechatNextPollTimeout(patch, 35_000)).toBe(35_000);
  });

  it('异常大值被上限截断（避免请求无限挂起）', () => {
    expect(resolveWechatNextPollTimeout({ longpolling_timeout_ms: 999_999 }, 35_000)).toBe(120_000);
  });
});
