// info 浏览器中继原生消息主机入口：解析 Chrome 原生消息帧并桥接本地 relay WebSocket
// info 主机通过发现文件定位 relay 端点，端口由应用动态发布，扩展无需配置固定端口

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import core from './host-core.js';

/** 当前脚本目录 */
const HOST_DIR = path.dirname(fileURLToPath(import.meta.url));

/** 由安装位置推导的 userData 目录（<userData>/browser-relay/native-host → <userData>） */
const HOST_SHARED_DIR = path.resolve(HOST_DIR, '..', '..');

/** 启动器配置文件名 */
const LAUNCHER_CONFIG = 'launcher.conf';

/** 断线重连间隔（毫秒） */
const RECONNECT_MS = 1000;

/** WebSocket 打开超时（毫秒） */
const OPEN_TIMEOUT_MS = 5000;

/** 是否已开始处理链路 */
let started = false;

/** 是否已处理会话打开 */
let opened = false;

/** 是否已结束 */
let closed = false;

/** 当前 relay WebSocket */
let socket = null;

/** 当前是否已通知扩展 */
let linked = false;

/** 分片编号 */
let chunkSeq = 0;

/** 当前侧栏对话 WebSocket */
let panelSocket = null;

/** 侧栏对话链路是否已启动 */
let panelStarted = false;
/** 面板套接字是否已完成 hello 鉴权 */
let panelAuthed = false;
/** 面板套接字就绪前的对话帧缓冲（鉴权后补发，避免首条消息丢失） */
const panelOutbox = [];
/** 面板帧缓冲上限 */
const PANEL_OUTBOX_LIMIT = 64;

/** 补发缓冲的面板帧（仅在已鉴权且套接字打开时） */
function flushPanelOutbox() {
  if (!isOpen(panelSocket) || !panelAuthed) {
    return;
  }
  while (panelOutbox.length > 0) {
    const frame = panelOutbox.shift();
    try {
      panelSocket.send(JSON.stringify({ t: 'frame', frame: frame }));
    } catch (error) {
      break;
    }
  }
}

/** 启动时由命令行提供的恢复会话路径 */
let startupResume = null;

/** link 消息携带的目标凭证 */
let startupTargetBinding;

/** 构造会话恢复允许目录：用户主目录、临时目录与用户数据目录 */
function resumeRoots(home) {
  const roots = [home, os.tmpdir()];
  if (process.env.YUNA_USER_DATA_DIR) {
    roots.push(process.env.YUNA_USER_DATA_DIR);
  }
  roots.push(HOST_SHARED_DIR);
  return roots;
}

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

/** 通知扩展链路接入被拒绝；未进入 linked 前也必须显式回执 */
function notifyLinkRejected(reason) {
  linked = false;
  send({ t: 'unlinked', reason: reason });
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
    const discovery = core.readDiscovery({ extraSharedDirs: [HOST_SHARED_DIR] });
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
    // info relay 端口接入后先声明凭证，等发现目标身份校验通过再通知扩展
    try {
      candidate.send(
        JSON.stringify({
          t: 'hostHello',
          token: discovery.info.token,
          ...(discovery.info.targetBinding ? { targetBinding: discovery.info.targetBinding } : {}),
        }),
      );
    } catch (error) {
      if (socket === candidate) {
        socket = null;
      }
      candidate.close();
      notifyUnlinked('relay-unreachable');
      if (!closed) {
        await sleep(RECONNECT_MS);
      }
      continue;
    }
    socket = candidate;
    if (core.verifyLinkTargetBinding(startupTargetBinding, discovery.info.targetIdentity)) {
      linked = true;
      send({ t: 'linked', targetBinding: startupTargetBinding });
      log('已连接 relay，端口 ' + String(discovery.info.port));
      const reason = await pump(candidate);
      if (socket === candidate) {
        socket = null;
      }
      notifyUnlinked(reason);
    } else {
      candidate.close();
      notifyLinkRejected('target-binding-mismatch');
    }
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
  if (panelSocket) {
    try {
      panelSocket.close();
    } catch (error) {
      // 忽略关闭异常
    }
    panelSocket = null;
  }
  process.exit(0);
}

/** 转发侧栏对话帧并等待断开 */
function pumpPanel(candidate) {
  return new Promise((resolve) => {
    candidate.onmessage = (event) => {
      if (typeof event.data !== 'string') {
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(event.data);
      } catch (error) {
        return;
      }
      if (parsed && parsed.t === 'helloOk') {
        panelAuthed = true;
        flushPanelOutbox();
        return;
      }
      if (parsed && parsed.t === 'frame') {
        send({ t: 'panel', frame: parsed.frame });
      }
    };
    candidate.onerror = () => resolve('panel-error');
    candidate.onclose = (event) => {
      resolve(
        typeof event.reason === 'string' && event.reason.length > 0
          ? event.reason
          : 'panel-closed',
      );
    };
  });
}

/** 连接主进程侧栏对话端点并收发 */
async function panelLinkLoop() {
  while (!closed) {
    const discovery = core.readPanelChatDiscovery({ extraSharedDirs: [HOST_SHARED_DIR] });
    if (!discovery.ok || !discovery.info) {
      await sleep(RECONNECT_MS);
      continue;
    }
    const candidate = await openSocket(core.panelChatWebSocketUrl(discovery.info));
    if (!candidate) {
      await sleep(RECONNECT_MS);
      continue;
    }
    panelSocket = candidate;
    panelAuthed = false;
    try {
      candidate.send(JSON.stringify({ t: 'hello', token: discovery.info.token }));
    } catch (error) {
      // 忽略 hello 发送异常
    }
    await pumpPanel(candidate);
    if (panelSocket === candidate) {
      panelSocket = null;
    }
    panelAuthed = false;
    if (!closed) {
      await sleep(RECONNECT_MS);
    }
  }
}

/** 启动侧栏对话链路（幂等） */
function startPanelLink() {
  if (panelStarted) {
    return;
  }
  panelStarted = true;
  panelLinkLoop().catch(() => {
    // 忽略链路异常，等待下次触发
  });
}

/** 读取启动器配置；缺失或损坏时返回 null */
function readLauncherConfig() {
  try {
    return core.parseLauncherConfig(fs.readFileSync(path.join(HOST_DIR, LAUNCHER_CONFIG), 'utf8'));
  } catch (error) {
    return null;
  }
}

/** 判断候选可执行文件是否为应用本体（排除 Node 运行时） */
function isAppBinary(candidate) {
  if (typeof candidate !== 'string' || candidate.length === 0) {
    return false;
  }
  const base = path.basename(candidate).toLowerCase();
  if (base === 'node' || base === 'node.exe' || base.startsWith('electron')) {
    return false;
  }
  return true;
}

/** 解析应用可执行文件：优先启动器配置，其次当前进程可执行文件 */
function resolveAppExecutable() {
  const config = readLauncherConfig();
  if (config && isAppBinary(config.node)) {
    return config.node;
  }
  if (isAppBinary(process.execPath)) {
    return process.execPath;
  }
  return null;
}

/** 读取路径信息，失败返回 null */
async function statPath(target) {
  try {
    return await fs.promises.stat(target);
  } catch (error) {
    return null;
  }
}

/** 会话打开失败：发送退出帧后延迟结束，确保帧写入管道 */
function failOpen(stderr) {
  send({ t: 'exit', code: null, stderr });
  log('会话打开失败: ' + stderr);
  setTimeout(shutdown, 10);
}

/** 启动链路（link 与降级会话模式共用） */
function startLink() {
  if (started) {
    return;
  }
  started = true;
  linkLoop().catch((error) => {
    log('链路异常: ' + (error && error.message ? error.message : 'unknown'));
    shutdown();
  });
}

/** 处理会话打开：校验目录、解析 resume、启动应用或降级为中继链路 */
async function handleOpen(message) {
  if (opened) {
    return;
  }
  opened = true;
  const home = os.homedir();
  const cwd = core.resolveSessionCwd(message.cwd, { home });
  if (!cwd) {
    failOpen('会话目录不合法');
    return;
  }
  const cwdStat = await statPath(cwd);
  if (!cwdStat || !cwdStat.isDirectory()) {
    failOpen('会话目录不存在');
    return;
  }
  let resume;
  let fallback;
  // info 命令行提供的恢复路径作为缺省值，扩展未携带 resume 时复用
  const requestedResume = message.resume !== undefined ? message.resume : startupResume;
  if (requestedResume !== undefined && requestedResume !== null) {
    const safeResume = core.validateSessionPath(requestedResume, { home });
    if (!safeResume) {
      // info 畸形或越权路径直接拒绝，不进入降级，避免误启动
      failOpen('会话路径不合法');
      return;
    }
    if (Array.isArray(message.sessions)) {
      const selection = core.selectSessionResume({
        sessions: message.sessions,
        resumeId: requestedResume,
        now: Date.now(),
      });
      if (selection.ok && selection.session) {
        resume = safeResume;
      } else {
        fallback = selection.fallback || 'unknown-session';
      }
    } else {
      const sessionStat = await statPath(safeResume);
      if (!sessionStat || !sessionStat.isFile()) {
        fallback = 'unknown-session';
      } else if (Date.now() - sessionStat.mtimeMs > core.DEFAULT_SESSION_MAX_AGE_MS) {
        fallback = 'expired-session';
      } else {
        resume = safeResume;
      }
    }
  }
  const appExecutable = resolveAppExecutable();
  if (!appExecutable) {
    // info 旧版启动器未提供应用可执行文件时降级为中继链路，保持浏览器可用
    log('未找到应用可执行文件，会话打开降级为中继链路');
    startLink();
    return;
  }
  const launchArgs = core.buildSessionLaunchArgs({ resume });
  if (launchArgs.length > 0) {
    try {
      // info 启动前用消费侧解析器回环校验，确保产出的参数格式可被主进程接受
      core.parseResumeLaunchArgs(launchArgs, { home, roots: resumeRoots(home) });
    } catch (error) {
      failOpen('会话恢复参数不合法');
      return;
    }
  }
  try {
    const child = spawn(appExecutable, launchArgs, {
      cwd,
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch (error) {
    failOpen('启动应用失败');
    return;
  }
  // info 仅上报应用已启动与回退原因，不输出会话路径等敏感信息
  send({ t: 'ready', pid: process.pid });
  send({
    t: 'exit',
    code: 0,
    stderr: fallback ? '已启动应用并回退为新会话（' + fallback + '）' : '已启动应用会话',
  });
  setTimeout(shutdown, 10);
}

/** 处理扩展消息 */
function handleMessage(message) {
  if (!core.isToHostMessage(message)) {
    log('忽略非法消息');
    return;
  }
  if (message.t === 'open') {
    handleOpen(message).catch((error) => {
      log('会话打开异常: ' + (error && error.message ? error.message : 'unknown'));
      shutdown();
    });
    return;
  }
  if (message.t === 'link') {
    if (typeof message.targetBinding === 'string') {
      startupTargetBinding = message.targetBinding;
    }
    startLink();
    startPanelLink();
    return;
  }
  if (message.t === 'panel') {
    // info 面板桥尚未鉴权/未就绪时先入队，鉴权完成后再补发
    if (isOpen(panelSocket) && panelAuthed) {
      try {
        panelSocket.send(JSON.stringify({ t: 'frame', frame: message.frame }));
      } catch (error) {
        // 忽略 panel 帧转发异常
      }
    } else {
      panelOutbox.push(message.frame);
      if (panelOutbox.length > PANEL_OUTBOX_LIMIT) {
        panelOutbox.shift();
      }
      startPanelLink();
    }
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
  // info 启动恢复参数在读取消息前解析：非法时按现有错误语义失败退出，不静默忽略
  try {
    startupResume = core.parseResumeLaunchArgs(process.argv, {
      home: os.homedir(),
      roots: resumeRoots(os.homedir()),
    });
  } catch (error) {
    log('会话恢复参数不合法: ' + (error && error.code ? error.code : 'invalid'));
    failOpen('会话恢复参数不合法');
    return;
  }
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
