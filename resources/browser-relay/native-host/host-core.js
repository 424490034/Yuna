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

/** 共享数据目录名 */
const SHARED_DIR_NAME = 'Yuna';

/** 发现文件相对路径 */
const DISCOVERY_RELATIVE = path.join('browser-relay', 'relay-endpoint.json');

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
    return typeof value.extensionId === 'string' && value.extensionId.length > 0;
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
  return false;
}

/**
 * 计算平台默认共享目录候选
 * @param {NodeJS.ProcessEnv} env 环境变量
 * @param {string} platform 平台
 * @param {string} home 用户主目录
 * @returns {string[]} 目录候选
 */
function sharedDirCandidates(env, platform, home) {
  const candidates = [];
  if (env.YUNA_USER_DATA_DIR) {
    candidates.push(env.YUNA_USER_DATA_DIR);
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
 * @param {{env?: NodeJS.ProcessEnv, platform?: string, home?: string}} options 选项
 * @returns {string[]} 发现文件路径
 */
function discoveryFileCandidates(options) {
  const env = (options && options.env) || process.env;
  const platform = (options && options.platform) || process.platform;
  const home = (options && options.home) || os.homedir();
  const dirs = sharedDirCandidates(env, platform, home);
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
  return { protocolVersion, port, token, pid, updatedAt };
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

module.exports = {
  MAX_FRAME_BYTES,
  PROTOCOL_VERSION,
  HostError,
  createFrameDecoder,
  encodeFrame,
  lineFrames,
  isToHostMessage,
  sharedDirCandidates,
  discoveryFileCandidates,
  validateDiscovery,
  readDiscovery,
  relayWebSocketUrl,
};
