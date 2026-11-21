// info 浏览器中继原生消息主机入口：解析 Chrome 原生消息帧并桥接本地 relay WebSocket
// info 主机通过发现文件定位 relay 端点，端口由应用动态发布，扩展无需配置固定端口

import core from './host-core.js';

/** 断线重连间隔（毫秒） */
const RECONNECT_MS = 1000;

/** WebSocket 打开超时（毫秒） */
const OPEN_TIMEOUT_MS = 5000;

/** 是否已开始处理链路 */
let started = false;

/** 是否已结束 */
let closed = false;

/** 当前 relay WebSocket */
let socket = null;

/** 当前是否已通知扩展 */
let linked = false;

/** 分片编号 */
let chunkSeq = 0;

/** 写 stderr 诊断日志 */
function log(message) {
  process.stderr.write('[yuna-browser-relay-host] ' + message + '\n');
}

/** 发送一条原生消息帧 */
function send(message) {
  if (closed) {
    return;
  }
  try {
    process.stdout.write(core.encodeFrame(message));
  } catch (error) {
    log('写入响应失败: ' + (error && error.message ? error.message : 'unknown'));
  }
}

/** 延时可取消 */
function sleep(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/** 判断 WebSocket 是否打开 */
function isOpen(candidate) {
  return Boolean(candidate) && candidate.readyState === 1;
}

/** 把 relay 行分片发给扩展 */
function forwardRelayLine(line) {
  chunkSeq += 1;
  for (const frame of core.lineFrames(line, chunkSeq)) {
    send(frame);
  }
}

/** 通知扩展当前链路断开 */
function notifyUnlinked(reason) {
  if (linked) {
    linked = false;
    send({ t: 'unlinked', reason: reason });
  }
}

/** 打开 relay WebSocket */
function openSocket(url) {
  return new Promise((resolve) => {
    if (typeof WebSocket !== 'function') {
      send({ t: 'exit', code: null, stderr: '当前运行环境不支持 WebSocket' });
      closed = true;
      resolve(null);
      return;
    }
    let settled = false;
    const candidate = new WebSocket(url);
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          candidate.close();
        } catch (error) {
          // 忽略关闭异常
        }
        resolve(null);
      }
    }, OPEN_TIMEOUT_MS);
    timer.unref?.();
    candidate.onopen = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(candidate);
    };
    candidate.onerror = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(null);
    };
    candidate.onclose = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(null);
    };
  });
}

/** 链路泵：等待 WebSocket 关闭 */
function pump(candidate) {
  return new Promise((resolve) => {
    candidate.onmessage = (event) => {
      if (typeof event.data === 'string') {
        forwardRelayLine(event.data);
      }
    };
    candidate.onerror = () => {
      resolve('relay-error');
    };
    candidate.onclose = (event) => {
      resolve(typeof event.reason === 'string' && event.reason.length > 0 ? event.reason : 'relay-closed');
    };
  });
}

/** 持续寻找并连接 relay */
async function linkLoop() {
  while (!closed) {
    const discovery = core.readDiscovery({});
    if (!discovery.ok || !discovery.info) {
      notifyUnlinked(discovery.reason || 'discovery-missing');
      await sleep(RECONNECT_MS);
      continue;
    }
    const candidate = await openSocket(core.relayWebSocketUrl(discovery.info));
    if (!candidate) {
      notifyUnlinked('relay-unreachable');
      await sleep(RECONNECT_MS);
      continue;
    }
    socket = candidate;
    linked = true;
    send({ t: 'linked' });
    log('已连接 relay，端口 ' + String(discovery.info.port));
    const reason = await pump(candidate);
    if (socket === candidate) {
      socket = null;
    }
    notifyUnlinked(reason);
    if (!closed) {
      await sleep(RECONNECT_MS);
    }
  }
}

/** 关闭链路并退出 */
function shutdown() {
  if (closed) {
    return;
  }
  closed = true;
  if (socket) {
    try {
      socket.close();
    } catch (error) {
      // 忽略关闭异常
    }
    socket = null;
  }
  process.exit(0);
}

/** 处理扩展消息 */
function handleMessage(message) {
  if (!core.isToHostMessage(message)) {
    log('忽略非法消息');
    return;
  }
  if (message.t === 'open') {
    send({ t: 'exit', code: null, stderr: '浏览器中继主机不支持会话模式' });
    return;
  }
  if (message.t === 'link') {
    if (started) {
      return;
    }
    started = true;
    linkLoop().catch((error) => {
      log('链路异常: ' + (error && error.message ? error.message : 'unknown'));
      shutdown();
    });
    return;
  }
  if (message.t === 'relay' && isOpen(socket)) {
    try {
      socket.send(message.line);
    } catch (error) {
      log('转发 relay 消息失败: ' + (error && error.message ? error.message : 'unknown'));
    }
  }
}

/** 主入口 */
function main() {
  const decoder = core.createFrameDecoder({});
  process.stdin.on('data', (chunk) => {
    let messages;
    try {
      messages = decoder.push(chunk);
    } catch (error) {
      log('消息帧解析失败: ' + (error && error.message ? error.message : 'unknown'));
      shutdown();
      return;
    }
    for (const message of messages) {
      handleMessage(message);
    }
  });
  process.stdin.on('end', shutdown);
  process.stdin.on('error', shutdown);
}

process.on('uncaughtException', (error) => {
  log('未捕获异常: ' + (error && error.message ? error.message : 'unknown'));
  shutdown();
});

main();
