// info 本地微信 iLink fake：模拟扫码、长轮询、发送与 typing 接口，用于无真实账号的渠道闭环验证。
// info 用法：node tools/channel-mock/wechat-fake.mjs --port 18082
// info 推送：POST /_mock/push {"text":"你好","userId":"wx-user-1"}
// info 出站：GET /_mock/outbound
import http from 'node:http';

/** 监听端口 */
const argPort = process.argv.indexOf('--port');
const PORT = argPort === -1 ? 18082 : Number(process.argv[argPort + 1]);
/** 本机服务基址（扫码成功后回填给客户端） */
const BASE_URL = `http://127.0.0.1:${PORT}`;

/** 待投递消息队列 */
let pendingMessages = [];
/** 增量游标 */
let updatesBuf = 'buf-0';
/** 出站消息记录 */
const outbound = [];
/** 消息自增 id */
let messageSeq = 2000;
/** 二维码轮询次数 */
let qrPollCount = 0;

/** 读取请求体 */
const readBody = (req) =>
  new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
  });

/** 返回 JSON */
const sendJson = (res, payload, status = 200) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
};

/** 构造微信入站消息 */
const buildInbound = (input) => {
  messageSeq += 1;
  return {
    message_id: messageSeq,
    seq: messageSeq,
    from_user_id: String(input.userId ?? 'wx-user-1'),
    session_id: String(input.sessionId ?? 'wx-session-1'),
    message_type: 1,
    context_token: String(input.contextToken ?? 'ctx-1'),
    item_list: [{ type: 1, text_item: { text: String(input.text ?? '') } }],
  };
};

/** 处理扫码与消息接口 */
const handleIlink = async (req, res, pathname) => {
  if (pathname === '/ilink/bot/get_bot_qrcode') {
    qrPollCount = 0;
    sendJson(res, {
      qrcode: 'mock-wechat-qr-1',
      qrcode_img_content: 'mock-wechat-login://local',
    });
    return;
  }
  if (pathname === '/ilink/bot/get_qrcode_status') {
    qrPollCount += 1;
    if (qrPollCount < 2) {
      sendJson(res, { status: 'wait' });
      return;
    }
    if (qrPollCount < 3) {
      sendJson(res, { status: 'scaned' });
      return;
    }
    sendJson(res, {
      status: 'confirmed',
      bot_token: 'mock-wechat-token',
      ilink_bot_id: 'mock-wechat-bot',
      baseurl: BASE_URL,
      ilink_user_id: 'mock-wechat-owner',
    });
    return;
  }
  if (pathname === '/ilink/bot/getupdates') {
    if (pendingMessages.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    const msgs = pendingMessages.splice(0);
    updatesBuf = `buf-${Number(updatesBuf.slice(4)) + 1}`;
    sendJson(res, {
      ret: 0,
      errcode: 0,
      msgs,
      get_updates_buf: updatesBuf,
      longpolling_timeout_ms: 1_000,
    });
    return;
  }
  if (pathname === '/ilink/bot/sendmessage') {
    const body = await readBody(req);
    const msg = body.msg ?? {};
    const items = Array.isArray(msg.item_list) ? msg.item_list : [];
    const text = items[0]?.text_item?.text ?? '';
    outbound.push({
      toUserId: String(msg.to_user_id ?? ''),
      text: String(text),
      contextToken: String(msg.context_token ?? ''),
      clientId: String(msg.client_id ?? ''),
      at: Date.now(),
    });
    sendJson(res, { ret: 0, errcode: 0, msg_id: `out-${outbound.length}` });
    return;
  }
  if (pathname === '/ilink/bot/getconfig') {
    sendJson(res, { ret: 0, errcode: 0, typing_ticket: 'mock-typing-ticket' });
    return;
  }
  if (pathname === '/ilink/bot/msg/notifystart' || pathname === '/ilink/bot/msg/notifystop') {
    sendJson(res, { ret: 0, errcode: 0 });
    return;
  }
  if (pathname === '/ilink/bot/typing') {
    sendJson(res, { ret: 0, errcode: 0 });
    return;
  }
  sendJson(res, { ret: 0, errcode: 0 });
};

/** 处理管理接口 */
const handleMock = async (req, res, pathname) => {
  if (req.method === 'GET' && pathname === '/_mock/health') {
    sendJson(res, { ok: true, port: PORT, pending: pendingMessages.length, outbound: outbound.length });
    return true;
  }
  if (req.method === 'GET' && pathname === '/_mock/outbound') {
    sendJson(res, { ok: true, outbound });
    return true;
  }
  if (req.method === 'POST' && pathname === '/_mock/push') {
    const body = await readBody(req);
    const message = buildInbound(body);
    pendingMessages.push(message);
    sendJson(res, { ok: true, message });
    return true;
  }
  if (req.method === 'POST' && pathname === '/_mock/reset') {
    pendingMessages = [];
    updatesBuf = 'buf-0';
    outbound.length = 0;
    qrPollCount = 0;
    sendJson(res, { ok: true });
    return true;
  }
  return false;
};

/** HTTP 服务 */
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url ?? '/', BASE_URL).pathname;
  try {
    if (pathname.startsWith('/_mock/')) {
      const handled = await handleMock(req, res, pathname);
      if (!handled) {
        sendJson(res, { ok: false, error: 'not found' }, 404);
      }
      return;
    }
    if (pathname.startsWith('/ilink/bot/')) {
      await handleIlink(req, res, pathname);
      return;
    }
    sendJson(res, { ok: false, error: 'not found' }, 404);
  } catch (error) {
    sendJson(res, { ret: -1, errcode: -1, errmsg: error instanceof Error ? error.message : String(error) }, 500);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[wechat-fake] listening http://127.0.0.1:${PORT}`);
});
