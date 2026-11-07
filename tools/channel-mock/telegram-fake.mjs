// info 本地 Telegram Bot API fake：模拟 getMe/getUpdates/sendMessage/edit 等接口，用于无真实凭据的渠道闭环验证。
// info 用法：node tools/channel-mock/telegram-fake.mjs --port 18081
// info 推送：POST /_mock/push {"text":"你好","chatId":"1001","userId":"1001"}
// info 出站：GET /_mock/outbound
import http from 'node:http';

/** 监听端口 */
const argPort = process.argv.indexOf('--port');
const PORT = argPort === -1 ? 18081 : Number(process.argv[argPort + 1]);

/** 待投递更新队列 */
let pendingUpdates = [];
/** 已消费到的最新 update_id */
let offset = 0;
/** 出站消息记录 */
const outbound = [];
/** 消息自增 id */
let messageSeq = 1000;
/** 更新自增 id */
let updateSeq = 10_000;
/** 等待中的 getUpdates 请求 */
const getUpdatesWaiters = new Set();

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
        try {
          resolve(Object.fromEntries(new URLSearchParams(raw)));
        } catch {
          resolve({});
        }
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

/** 构造 Telegram 消息对象 */
const buildMessage = (input) => {
  messageSeq += 1;
  const chatId = String(input.chatId ?? '1001');
  const userId = String(input.userId ?? chatId);
  return {
    message_id: messageSeq,
    date: Math.floor(Date.now() / 1000),
    chat: {
      id: Number(chatId),
      type: String(input.chatType ?? 'private'),
      first_name: 'Mock Chat',
      username: 'mock_chat',
    },
    from: {
      id: Number(userId),
      is_bot: false,
      first_name: 'Mock User',
      username: 'mock_user',
    },
    text: String(input.text ?? ''),
  };
};

/** 投递一条更新并叫醒长轮询 */
const pushUpdate = (update) => {
  pendingUpdates.push(update);
  for (const waiter of getUpdatesWaiters) {
    waiter();
  }
  getUpdatesWaiters.clear();
};

/** 等待新更新或超时 */
const waitForUpdates = (timeoutMs) =>
  new Promise((resolve) => {
    if (pendingUpdates.length > 0) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      getUpdatesWaiters.delete(done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    getUpdatesWaiters.add(done);
  });

/** 处理 Bot API 方法 */
const handleBotMethod = async (method, body, res) => {
  console.log(`[telegram-fake] ${method}`);
  if (method === 'getMe') {
    sendJson(res, {
      ok: true,
      result: { id: 9001, is_bot: true, first_name: 'Mock Yuna Bot', username: 'mock_yuna_bot' },
    });
    return;
  }
  if (method === 'getUpdates') {
    const timeoutMs = Math.min(Math.max(Number(body.timeout ?? 1) * 1000, 500), 25_000);
    await waitForUpdates(timeoutMs);
    const requestedOffset = Number(body.offset ?? 0);
    if (Number.isFinite(requestedOffset) && requestedOffset > offset) {
      offset = requestedOffset;
    }
    const updates = pendingUpdates.filter((item) => item.update_id >= offset);
    if (updates.length > 0) {
      offset = updates[updates.length - 1].update_id + 1;
      pendingUpdates = pendingUpdates.filter((item) => item.update_id >= offset);
      console.log(`[telegram-fake] getUpdates -> ${updates.length} update(s)`);
    }
    sendJson(res, { ok: true, result: updates });
    return;
  }
  if (method === 'sendMessage') {
    const message = buildMessage({
      chatId: body.chat_id,
      userId: body.chat_id,
      text: body.text,
      chatType: Number(body.chat_id) < 0 ? 'group' : 'private',
    });
    outbound.push({
      method,
      chatId: String(body.chat_id ?? ''),
      text: String(body.text ?? ''),
      replyToMessageId: body.reply_parameters?.message_id ?? null,
      messageId: message.message_id,
      at: Date.now(),
    });
    sendJson(res, { ok: true, result: message });
    return;
  }
  if (method === 'editMessageText') {
    outbound.push({
      method,
      chatId: String(body.chat_id ?? ''),
      messageId: Number(body.message_id ?? 0),
      text: String(body.text ?? ''),
      at: Date.now(),
    });
    sendJson(res, { ok: true, result: true });
    return;
  }
  if (method === 'sendChatAction' || method === 'deleteWebhook' || method === 'setWebhook') {
    sendJson(res, { ok: true, result: true });
    return;
  }
  if (method === 'getWebhookInfo') {
    sendJson(res, { ok: true, result: { url: '', has_custom_certificate: false, pending_update_count: 0 } });
    return;
  }
  // info 未实现方法统一返回成功，避免 Telegraf 启动探测中断
  sendJson(res, { ok: true, result: true });
};

/** 处理管理接口 */
const handleMock = async (req, res, url) => {
  if (req.method === 'GET' && url.pathname === '/_mock/health') {
    sendJson(res, {
      ok: true,
      port: PORT,
      pending: pendingUpdates.length,
      outbound: outbound.length,
      activeGetUpdates: getUpdatesWaiters.size,
    });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/_mock/outbound') {
    sendJson(res, { ok: true, outbound });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/_mock/push') {
    const body = await readBody(req);
    const message = buildMessage(body);
    updateSeq += 1;
    pushUpdate({ update_id: updateSeq, message });
    sendJson(res, { ok: true, update: { message } });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/_mock/reset') {
    pendingUpdates = [];
    offset = 0;
    outbound.length = 0;
    sendJson(res, { ok: true });
    return true;
  }
  return false;
};

/** HTTP 服务 */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  try {
    if (url.pathname.startsWith('/_mock/')) {
      const handled = await handleMock(req, res, url);
      if (!handled) {
        sendJson(res, { ok: false, error: 'not found' }, 404);
      }
      return;
    }
    const matched = url.pathname.match(/^\/bot([^/]+)\/([^/]+)$/);
    if (!matched) {
      sendJson(res, { ok: false, error: 'not found' }, 404);
      return;
    }
    const body = await readBody(req);
    await handleBotMethod(matched[2], body, res);
  } catch (error) {
    sendJson(res, { ok: false, error: error instanceof Error ? error.message : String(error) }, 500);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[telegram-fake] listening http://127.0.0.1:${PORT}`);
});
