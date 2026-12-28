'use strict';

// info 浏览器中继原生消息主机核心：消息帧编解码、发现文件校验与 relay 地址构造
// info 本文件只依赖 Node 标准库，供 host.mjs 与单测复用

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** 原生消息单帧上限（字节） */
const MAX_FRAME_BYTES = 1024 * 1024;

/** 分片字符数上限 */
const CHUNK_CHARS = 256 * 1024;

/** 分片帧安全上限（字节） */
const CHUNK_FRAME_LIMIT_BYTES = 900 * 1024;

/** 原生消息主机能力协议版本 */
const PROTOCOL_VERSION = 1;

/** 历史会话默认有效期：七天 */
const DEFAULT_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 会话路径长度上限 */
const MAX_SESSION_PATH_LENGTH = 4096;

/** 启动恢复参数前缀（与主进程消费侧保持一致） */
const RESUME_ARG_PREFIX = '--yuna-browser-resume=';

/** 路径中的控制字符 */
const SESSION_PATH_CONTROL = /[\u0000-\u001f\u007f]/;

/** 路径中的 URL 协议前缀 */
const SESSION_PATH_URL = /^[a-z][a-z0-9+.-]*:\/\//i;

/** base64url 字符白名单 */
const TARGET_BINDING_PATTERN = /^[A-Za-z0-9_-]+$/;

/** 共享数据目录名 */
const SHARED_DIR_NAME = 'Yuna';

/** 发现文件相对路径 */
const DISCOVERY_RELATIVE = path.join('browser-relay', 'relay-endpoint.json');

/** 侧栏对话端点发现相对路径（与 relay 同目录） */
const PANEL_CHAT_DISCOVERY_RELATIVE = path.join('browser-relay', 'panel-chat-endpoint.json');

/** 业务错误 */
class HostError extends Error {
  /**
   * 构造错误
   * @param {string} code 错误码
   * @param {string} message 错误文案
   */
  constructor(code, message) {
    super(message || code);
    this.name = 'HostError';
    this.code = code;
  }
}

/**
 * 创建增量帧解码器
 * @param {{maxBytes?: number}} options 选项
 * @returns {{push: function(Buffer): unknown[], pending: function(): number}} 解码器
 */
function createFrameDecoder(options) {
  const maxBytes = (options && options.maxBytes) || MAX_FRAME_BYTES;
  let buffer = Buffer.alloc(0);
  return {
    /**
     * 追加数据并返回完整消息
     * @param {Buffer} chunk 数据块
     * @returns {unknown[]} 消息列表
     */
    push(chunk) {
      buffer = Buffer.concat([buffer, chunk]);
      const messages = [];
      while (buffer.length >= 4) {
        const length = buffer.readUInt32LE(0);
        if (length === 0 || length > maxBytes) {
          throw new HostError('invalid-frame', '消息长度不合法');
        }
        if (buffer.length < 4 + length) {
          break;
        }
        const payload = buffer.subarray(4, 4 + length);
        buffer = buffer.subarray(4 + length);
        try {
          messages.push(JSON.parse(payload.toString('utf8')));
        } catch (error) {
          throw new HostError('invalid-frame', '消息不是合法 JSON');
        }
      }
      return messages;
    },
    /**
     * 未消费字节数
     * @returns {number} 字节数
     */
    pending() {
      return buffer.length;
    },
  };
}

/**
 * 编码一条原生消息帧
 * @param {unknown} value 消息
 * @returns {Buffer} 帧数据
 */
function encodeFrame(value) {
  const payload = Buffer.from(JSON.stringify(value), 'utf8');
  if (payload.length > MAX_FRAME_BYTES) {
    throw new HostError('message-too-large', '响应消息过大');
  }
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

/**
 * 把一条 relay 行拆成原生消息帧
 * @param {string} line relay 行
 * @param {number} chunkId 分片编号
 * @returns {object[]} 帧列表
 */
function lineFrames(line, chunkId) {
  const whole = { t: 'relay', line };
  if (Buffer.byteLength(JSON.stringify(whole), 'utf8') <= CHUNK_FRAME_LIMIT_BYTES) {
    return [whole];
  }
  const frames = [];
  let start = 0;
  while (start < line.length) {
    let end = Math.min(line.length, start + CHUNK_CHARS);
    for (;;) {
      const last = line.charCodeAt(end - 1);
      if (end < line.length && last >= 0xd800 && last <= 0xdbff) {
        end -= 1;
      }
      const frame = {
        t: 'chunk',
        relay: true,
        id: chunkId,
        index: frames.length,
        last: end === line.length,
        data: line.slice(start, end),
      };
      if (Buffer.byteLength(JSON.stringify(frame), 'utf8') <= CHUNK_FRAME_LIMIT_BYTES) {
        frames.push(frame);
        break;
      }
      end = start + Math.max(1, Math.floor((end - start) / 2));
    }
    start = end;
  }
  return frames;
}

/**
 * 判断是否为扩展请求
 * @param {unknown} value 消息
 * @returns {boolean} 是否合法
 */
function isToHostMessage(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  if (value.t === 'link') {
    return (
      typeof value.extensionId === 'string' &&
      value.extensionId.length > 0 &&
      (value.targetBinding === undefined ||
        (typeof value.targetBinding === 'string' && value.targetBinding.length > 0))
    );
  }
  if (value.t === 'open') {
    // info resume 为可选会话路径；旧消息不带该字段时保持兼容
    return (
      typeof value.cwd === 'string' &&
      typeof value.extensionId === 'string' &&
      (value.resume === undefined ||
        (typeof value.resume === 'string' && value.resume.length > 0))
    );
  }
  if (value.t === 'relay') {
    return typeof value.line === 'string';
  }
  if (value.t === 'panel') {
    // info 侧栏对话帧：经 relay 以外的 panel-chat 通道转发
    return value.frame !== null && typeof value.frame === 'object';
  }
  return false;
}

/**
 * 解码 base64url 文本；格式非法时返回 null
 * @param {string} value base64url 文本
 * @returns {string|null} UTF-8 文本或 null
 */
function decodeRelayTargetBinding(value) {
  if (!TARGET_BINDING_PATTERN.test(value)) {
    return null;
  }
  return Buffer.from(value, 'base64url').toString('utf8');
}

/**
 * 校验 link 消息携带的目标凭证
 * @param {string|undefined} binding link 消息中的凭证
 * @param {object|undefined} expectedIdentity 发现文件中的目标身份
 * @returns {boolean} 是否一致
 */
function verifyLinkTargetBinding(binding, expectedIdentity) {
  if (!expectedIdentity || !expectedIdentity.browserId || !expectedIdentity.profileKey) {
    return true;
  }
  if (!binding) {
    return false;
  }
  const raw = decodeRelayTargetBinding(binding);
  if (!raw) {
    return false;
  }
  try {
    const payload = JSON.parse(raw);
    return Boolean(
      payload &&
        payload.identity &&
        payload.identity.browserId === expectedIdentity.browserId &&
        payload.identity.profileKey === expectedIdentity.profileKey,
    );
  } catch (error) {
    return false;
  }
}

/**
 * 展开路径开头的用户主目录
 * @param {string} value 原始路径
 * @param {string} home 用户主目录
 * @returns {string} 展开后的路径
 */
function expandHomePath(value, home) {
  if (value === '' || value === '~') {
    return home;
  }
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(home, value.slice(2));
  }
  return value;
}

/**
 * 解析会话启动目录，空串与 ~ 均落到用户主目录
 * @param {unknown} value 目录值
 * @param {{home?: string}} options 选项
 * @returns {string|null} 绝对目录或 null
 */
function resolveSessionCwd(value, options) {
  if (typeof value !== 'string' || SESSION_PATH_CONTROL.test(value)) {
    return null;
  }
  const home = (options && options.home) || os.homedir();
  const expanded = expandHomePath(value, home);
  if (expanded.length === 0) {
    return null;
  }
  return path.resolve(expanded);
}

/**
 * 校验会话文件路径：必须是绝对路径且不含越权片段
 * @param {unknown} value 路径值
 * @param {{home?: string}} options 选项
 * @returns {string|null} 规范化后的绝对路径或 null
 */
function validateSessionPath(value, options) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_SESSION_PATH_LENGTH) {
    return null;
  }
  if (SESSION_PATH_CONTROL.test(value) || SESSION_PATH_URL.test(value)) {
    return null;
  }
  const home = (options && options.home) || os.homedir();
  const expanded = expandHomePath(value, home);
  if (!path.isAbsolute(expanded) || /^\\\\[.?]\\/.test(expanded)) {
    return null;
  }
  const segments = expanded.split(/[\\/]+/);
  if (segments.some((segment) => segment === '..')) {
    return null;
  }
  const normalized = path.normalize(expanded);
  if (normalized === '.' || normalized.length === 0) {
    return null;
  }
  return normalized;
}

/**
 * 判断规范化路径是否位于允许根目录内
 * @param {string} target 目标路径
 * @param {string[]} roots 允许根目录
 * @returns {boolean} 是否位于允许目录
 */
function isPathWithinRoots(target, roots) {
  if (!Array.isArray(roots) || roots.length === 0) {
    return true;
  }
  const resolved = path.resolve(target);
  return roots.some((root) => {
    if (typeof root !== 'string' || root.length === 0) {
      return false;
    }
    const relative = path.relative(path.resolve(root), resolved);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
}

/**
 * 解析启动恢复参数：未携带返回 null，非法路径抛 HostError（失败即报错，不静默忽略）
 * @param {string[]} argv 命令行参数
 * @param {{home?: string, roots?: string[]}} options 选项
 * @returns {string|null} 规范化后的会话路径或 null
 */
function parseResumeLaunchArgs(argv, options) {
  if (!Array.isArray(argv)) {
    return null;
  }
  let raw = null;
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.startsWith(RESUME_ARG_PREFIX)) {
      raw = arg.slice(RESUME_ARG_PREFIX.length);
    }
  }
  if (raw === null) {
    return null;
  }
  if (raw.length === 0) {
    throw new HostError('invalid-resume', '会话恢复参数为空');
  }
  const home = (options && options.home) || os.homedir();
  const safe = validateSessionPath(raw, { home });
  if (!safe) {
    throw new HostError('invalid-resume', '会话恢复路径不合法');
  }
  const roots = (options && options.roots) || [home];
  if (!isPathWithinRoots(safe, roots)) {
    throw new HostError('invalid-resume', '会话恢复路径不在允许目录');
  }
  return safe;
}

/**
 * 判断是否为可用的历史会话条目（字段形状与路径安全）
 * @param {unknown} value 会话条目
 * @returns {boolean} 是否合法
 */
function isPastSession(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const record = value;
  if (
    typeof record.path !== 'string' ||
    record.path.length === 0 ||
    record.path.length > MAX_SESSION_PATH_LENGTH ||
    SESSION_PATH_CONTROL.test(record.path) ||
    typeof record.id !== 'string' ||
    record.id.length === 0 ||
    typeof record.cwd !== 'string' ||
    record.cwd.length === 0 ||
    (record.title !== null && typeof record.title !== 'string') ||
    typeof record.prompt !== 'string' ||
    typeof record.modified !== 'number' ||
    !Number.isFinite(record.modified)
  ) {
    return false;
  }
  return true;
}

/**
 * 规范化历史会话列表：丢弃畸形项并按路径去重保留最新
 * @param {unknown} value 会话列表
 * @returns {object[]} 规范化后的列表
 */
function normalizePastSessions(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  const byPath = new Map();
  for (const item of value) {
    if (!isPastSession(item)) {
      continue;
    }
    const existing = byPath.get(item.path);
    if (!existing || item.modified > existing.modified) {
      byPath.set(item.path, {
        path: item.path,
        id: item.id,
        cwd: item.cwd,
        title: item.title,
        prompt: item.prompt,
        modified: item.modified,
      });
    }
  }
  return [...byPath.values()].sort((left, right) => right.modified - left.modified);
}

/**
 * 按目录过滤历史会话并去重
 * @param {unknown} value 会话列表
 * @param {string[]} cwds 目录列表
 * @returns {object[]} 过滤后的列表
 */
function listPastSessions(value, cwds) {
  if (!Array.isArray(cwds)) {
    return [];
  }
  const wanted = new Set(cwds.filter((cwd) => typeof cwd === 'string' && cwd.length > 0));
  if (wanted.size === 0) {
    return [];
  }
  return normalizePastSessions(value).filter((session) => wanted.has(session.cwd));
}

/**
 * 判断两个会话路径是否指向同一文件
 * @param {string} left 路径
 * @param {string} right 路径
 * @returns {boolean} 是否相同
 */
function sameSessionPath(left, right) {
  return left === right || path.resolve(left) === path.resolve(right);
}

/**
 * 选择可恢复的历史会话；未知或过期时返回降级原因
 * @param {{sessions?: unknown, resumeId?: unknown, now?: number, maxAgeMs?: number}} input 查询参数
 * @returns {{ok: boolean, session?: object, fallback?: string}} 选择结果
 */
function selectSessionResume(input) {
  const resumeId = input && input.resumeId;
  if (typeof resumeId !== 'string' || resumeId.length === 0) {
    return { ok: false, fallback: 'unknown-session' };
  }
  const now = input && typeof input.now === 'number' ? input.now : Date.now();
  const maxAgeMs =
    input && typeof input.maxAgeMs === 'number'
      ? input.maxAgeMs
      : DEFAULT_SESSION_MAX_AGE_MS;
  const session = normalizePastSessions(input && input.sessions).find(
    (item) => item.id === resumeId || sameSessionPath(item.path, resumeId),
  );
  if (!session) {
    return { ok: false, fallback: 'unknown-session' };
  }
  if (now - session.modified > maxAgeMs) {
    return { ok: false, fallback: 'expired-session' };
  }
  return { ok: true, session };
}

/**
 * 构造带可选 resume 的 open 消息；失效会话丢弃 resume 并回退为新建
 * @param {{cwd?: unknown, extensionId?: unknown, resume?: unknown, sessions?: unknown, now?: number, maxAgeMs?: number}} input 输入
 * @returns {{message: object, fallback?: string}} 构造结果
 */
function buildSessionOpen(input) {
  const source = input && typeof input === 'object' ? input : {};
  const message = {
    t: 'open',
    cwd: typeof source.cwd === 'string' ? source.cwd : '',
    extensionId: typeof source.extensionId === 'string' ? source.extensionId : '',
  };
  if (typeof source.resume !== 'string' || source.resume.length === 0) {
    return { message };
  }
  // info 未提供历史列表时信任调用方，保持旧链路可直接携带 resume
  if (!Array.isArray(source.sessions)) {
    message.resume = source.resume;
    return { message };
  }
  const selection = selectSessionResume({
    sessions: source.sessions,
    resumeId: source.resume,
    now: source.now,
    maxAgeMs: source.maxAgeMs,
  });
  if (!selection.ok || !selection.session) {
    return { message, fallback: selection.fallback };
  }
  message.resume = selection.session.path;
  return { message };
}

/**
 * 协商历史会话与恢复能力；旧 relay 缺字段时返回 false
 * @param {unknown} hello 扩展握手消息
 * @returns {{pastSessions: boolean, resume: boolean}} 能力结果
 */
function negotiateSessionCapabilities(hello) {
  const record = hello && typeof hello === 'object' && !Array.isArray(hello) ? hello : {};
  const supports = (value, minimum) =>
    typeof value === 'number' && Number.isInteger(value) && value >= minimum;
  return {
    pastSessions: supports(record.pastSessionsProtocol, 1),
    resume: supports(record.sessionResumeProtocol, 1),
  };
}

/**
 * 解析启动器配置文本（launcher.conf）
 * @param {unknown} content 配置文本
 * @returns {{node?: string, runAsNode?: boolean}|null} 配置或 null
 */
function parseLauncherConfig(content) {
  if (typeof content !== 'string') {
    return null;
  }
  const result = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    const index = trimmed.indexOf('=');
    if (index <= 0) {
      continue;
    }
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim();
    if (key === 'node' && value.length > 0) {
      result.node = value;
    } else if (key === 'runAsNode') {
      result.runAsNode = value !== '0';
    }
  }
  return result.node || result.runAsNode !== undefined ? result : null;
}

/**
 * 构造启动应用会话的参数；resume 通过长选项传递，避免被绝对路径分发逻辑误判
 * @param {{resume?: string}} options 选项
 * @returns {string[]} 启动参数
 */
function buildSessionLaunchArgs(options) {
  if (!options || typeof options.resume !== 'string' || options.resume.length === 0) {
    return [];
  }
  return ['--yuna-browser-resume=' + options.resume];
}

/**
 * 计算平台默认共享目录候选
 * @param {NodeJS.ProcessEnv} env 环境变量
 * @param {string} platform 平台
 * @param {string} home 用户主目录
 * @param {string[]} [extraDirs] 调用方补充的候选目录（如主机安装位置推导出的 userData）
 * @returns {string[]} 目录候选
 */
function sharedDirCandidates(env, platform, home, extraDirs) {
  const candidates = [];
  if (env.YUNA_USER_DATA_DIR) {
    candidates.push(env.YUNA_USER_DATA_DIR);
  }
  if (Array.isArray(extraDirs)) {
    for (const dir of extraDirs) {
      if (typeof dir === 'string' && dir.length > 0 && !candidates.includes(dir)) {
        candidates.push(dir);
      }
    }
  }
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    candidates.push(path.join(appData, SHARED_DIR_NAME));
    candidates.push(path.join(appData, 'Yuna-dev'));
    return candidates;
  }
  if (platform === 'darwin') {
    const support = path.join(home, 'Library', 'Application Support');
    candidates.push(path.join(support, SHARED_DIR_NAME));
    candidates.push(path.join(support, 'Yuna-dev'));
    return candidates;
  }
  const configHome = env.XDG_CONFIG_HOME || path.join(home, '.config');
  candidates.push(path.join(configHome, SHARED_DIR_NAME));
  candidates.push(path.join(configHome, 'Yuna-dev'));
  return candidates;
}

/**
 * 解析发现文件候选路径
 * @param {{env?: NodeJS.ProcessEnv, platform?: string, home?: string, extraSharedDirs?: string[]}} options 选项
 * @returns {string[]} 发现文件路径
 */
function discoveryFileCandidates(options) {
  const env = (options && options.env) || process.env;
  const platform = (options && options.platform) || process.platform;
  const home = (options && options.home) || os.homedir();
  const dirs = sharedDirCandidates(env, platform, home, options && options.extraSharedDirs);
  return dirs.map((dir) => path.join(dir, DISCOVERY_RELATIVE));
}

/**
 * 校验发现对象
 * @param {unknown} value 发现内容
 * @param {number} now 当前时间
 * @returns {object|null} 合法发现信息
 */
function validateDiscovery(value, now) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const port = value.port;
  const token = value.token;
  const pid = value.pid;
  const updatedAt = value.updatedAt;
  const protocolVersion = value.protocolVersion;
  if (
    typeof port !== 'number' ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    typeof token !== 'string' ||
    token.length === 0 ||
    token.length > 256 ||
    typeof pid !== 'number' ||
    !Number.isInteger(pid) ||
    pid < 1 ||
    typeof updatedAt !== 'number' ||
    !Number.isFinite(updatedAt) ||
    updatedAt > now + 60000 ||
    typeof protocolVersion !== 'number'
  ) {
    return null;
  }
  if (protocolVersion !== PROTOCOL_VERSION) {
    return null;
  }
  return {
    protocolVersion,
    port,
    token,
    pid,
    updatedAt,
    ...(typeof value.targetBinding === 'string' && value.targetBinding.length > 0
      ? { targetBinding: value.targetBinding }
      : {}),
    ...(value.targetIdentity && value.targetIdentity.browserId && value.targetIdentity.profileKey
      ? { targetIdentity: value.targetIdentity }
      : {}),
  };
}

/**
 * 判断进程是否存活
 * @param {number} pid 进程 id
 * @returns {boolean} 是否存活
 */
function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * 读取可用的发现文件
 * @param {{env?: NodeJS.ProcessEnv, platform?: string, home?: string, now?: number}} options 选项
 * @returns {{ok: boolean, info?: object, reason?: string, path?: string}} 读取结果
 */
function readDiscovery(options) {
  const now = (options && options.now) || Date.now();
  const files = discoveryFileCandidates(options);
  for (const file of files) {
    try {
      const payload = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(payload);
      const info = validateDiscovery(parsed, now);
      if (info && isProcessAlive(info.pid)) {
        return { ok: true, info, path: file };
      }
    } catch (error) {
      // 继续尝试下一个候选
    }
  }
  return { ok: false, reason: 'discovery-missing' };
}

/**
 * 构造 relay WebSocket 地址
 * @param {{port: number, token: string}} info 发现信息
 * @returns {string} WebSocket 地址
 */
function relayWebSocketUrl(info) {
  return 'ws://127.0.0.1:' + String(info.port) + '/ext?token=' + encodeURIComponent(info.token);
}

/**
 * 读取侧栏对话端点发现
 * @param {{env?: NodeJS.ProcessEnv, platform?: string, home?: string, extraSharedDirs?: string[]}} options 选项
 * @returns {{ok: boolean, info?: {port: number, token: string}, reason?: string, path?: string}} 结果
 */
function readPanelChatDiscovery(options) {
  const env = (options && options.env) || process.env;
  const platform = (options && options.platform) || process.platform;
  const home = (options && options.home) || os.homedir();
  const dirs = sharedDirCandidates(env, platform, home, options && options.extraSharedDirs);
  for (const dir of dirs) {
    const file = path.join(dir, PANEL_CHAT_DISCOVERY_RELATIVE);
    let payload;
    try {
      payload = fs.readFileSync(file, 'utf8');
    } catch (error) {
      continue;
    }
    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch (error) {
      return { ok: false, reason: 'panel-chat-discovery-invalid-json' };
    }
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.port !== 'number' ||
      typeof parsed.token !== 'string' ||
      parsed.token.length === 0
    ) {
      return { ok: false, reason: 'panel-chat-discovery-invalid-shape' };
    }
    return { ok: true, info: { port: parsed.port, token: parsed.token }, path: file };
  }
  return { ok: false, reason: 'panel-chat-discovery-missing' };
}

/**
 * 构造侧栏对话 WebSocket 地址（token 由首帧 hello 携带）
 * @param {{port: number, token: string}} info 发现信息
 * @returns {string} WebSocket 地址
 */
function panelChatWebSocketUrl(info) {
  return 'ws://127.0.0.1:' + String(info.port);
}

module.exports = {
  MAX_FRAME_BYTES,
  PROTOCOL_VERSION,
  DEFAULT_SESSION_MAX_AGE_MS,
  RESUME_ARG_PREFIX,
  HostError,
  createFrameDecoder,
  encodeFrame,
  lineFrames,
  isToHostMessage,
  verifyLinkTargetBinding,
  expandHomePath,
  resolveSessionCwd,
  validateSessionPath,
  isPathWithinRoots,
  parseResumeLaunchArgs,
  isPastSession,
  normalizePastSessions,
  listPastSessions,
  selectSessionResume,
  buildSessionOpen,
  negotiateSessionCapabilities,
  parseLauncherConfig,
  buildSessionLaunchArgs,
  sharedDirCandidates,
  discoveryFileCandidates,
  validateDiscovery,
  readDiscovery,
  relayWebSocketUrl,
  readPanelChatDiscovery,
  panelChatWebSocketUrl,
};
