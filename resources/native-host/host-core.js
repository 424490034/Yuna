'use strict';

const net = module.require('node:net');

/** 最大消息字节数 */
const DEFAULT_MAX_BYTES = 1024 * 1024;

/** 允许的请求头名称 */
const SAFE_HEADERS = new Set([
  'accept',
  'accept-language',
  'origin',
  'range',
  'referer',
]);

/** 私网域名后缀 */
const PRIVATE_SUFFIXES = ['.local', '.localhost', '.internal', '.lan', '.home'];

/** 允许的下载协议 */
const ALLOWED_SCHEMES = new Set(['http:', 'https:', 'ftp:', 'magnet:']);

/** 原生主机业务错误 */
class HostError extends Error {
  /**
   * 创建主机错误
   * @param {string} code 错误码
   * @param {string} message 描述
   */
  constructor(code, message) {
    super(message || code);
    this.name = 'HostError';
    this.code = code;
    this.reason = code;
  }
}

/**
 * 创建长度前缀帧解码器
 * @param {{maxBytes?: number}} options 配置
 * @returns {{push: Function, pending: Function}} 解码器
 */
function createFrameDecoder(options) {
  const maxBytes = (options && options.maxBytes) || DEFAULT_MAX_BYTES;
  let buffer = Buffer.alloc(0);
  return {
    /**
     * 追加数据并取出完整帧
     * @param {Buffer} chunk 数据块
     * @returns {Array<unknown>} 消息列表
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
        } catch {
          throw new HostError('invalid-frame', '消息不是合法 JSON');
        }
      }
      return messages;
    },
    /**
     * 读取未消费字节数
     * @returns {number} 字节数
     */
    pending() {
      return buffer.length;
    },
  };
}

/**
 * 编码长度前缀帧
 * @param {unknown} value 消息
 * @param {number} maxBytes 最大字节数
 * @returns {Buffer} 帧数据
 */
function encodeFrame(value, maxBytes) {
  const limit = maxBytes || DEFAULT_MAX_BYTES;
  const payload = Buffer.from(JSON.stringify(value), 'utf8');
  if (payload.length > limit) {
    throw new HostError('message-too-large', '响应消息过大');
  }
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

/**
 * 判断 Chromium 扩展来源
 * @param {string} value 来源
 * @returns {boolean} 是否合法
 */
function isChromiumOrigin(value) {
  return /^chrome-extension:\/\/[a-p]{32}\/?$/.test(value);
}

/**
 * 判断 Firefox 扩展来源
 * @param {string} value 来源
 * @returns {boolean} 是否合法
 */
function isFirefoxOrigin(value) {
  return /^moz-extension:\/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

/**
 * 判断 Firefox 扩展 ID
 * @param {string} value 扩展 ID
 * @returns {boolean} 是否合法
 */
function isFirefoxExtensionId(value) {
  return /^[A-Za-z0-9._@-]{1,128}$/.test(value);
}

/**
 * 去除来源末尾斜杠
 * @param {string} value 来源
 * @returns {string} 规范化来源
 */
function normalizeOrigin(value) {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}

/**
 * 校验调用方与消息来源
 * @param {string} callerArg 启动参数
 * @param {string} messageOrigin 消息来源
 * @param {object} config 主机配置
 * @returns {{origin: string, browser: string}} 来源信息
 */
function validateCaller(callerArg, messageOrigin, config) {
  if (!callerArg || !messageOrigin) {
    throw new HostError('origin-rejected', '缺少扩展来源');
  }
  const allowedOrigins = (config.allowedOrigins || []).map(normalizeOrigin);
  const allowedExtensions = config.allowedExtensions || [];
  if (isChromiumOrigin(callerArg)) {
    if (allowedOrigins.indexOf(normalizeOrigin(callerArg)) < 0) {
      throw new HostError('origin-rejected', '扩展来源未被允许');
    }
    if (!isChromiumOrigin(messageOrigin)) {
      throw new HostError('origin-rejected', '消息来源不是扩展来源');
    }
    if (normalizeOrigin(callerArg) !== normalizeOrigin(messageOrigin)) {
      throw new HostError('origin-rejected', '消息来源与调用方不一致');
    }
    return { origin: normalizeOrigin(messageOrigin), browser: 'chromium' };
  }
  if (isFirefoxExtensionId(callerArg)) {
    if (allowedExtensions.indexOf(callerArg) < 0) {
      throw new HostError('origin-rejected', 'Firefox 扩展未被允许');
    }
    if (!isFirefoxOrigin(messageOrigin)) {
      throw new HostError('origin-rejected', 'Firefox 消息来源无效');
    }
    return { origin: normalizeOrigin(messageOrigin), browser: 'firefox' };
  }
  throw new HostError('origin-rejected', '不支持的调用方来源');
}

/**
 * 判断 IPv4 是否私网
 * @param {string} host 地址
 * @returns {boolean} 是否私网
 */
function isPrivateIpv4(host) {
  const parts = host.split('.');
  if (parts.length !== 4) {
    return false;
  }
  const values = parts.map((item) => Number(item));
  if (values.some((item) => !Number.isInteger(item) || item < 0 || item > 255)) {
    return true;
  }
  const [first, second] = values;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 198 && (second === 18 || second === 19)) ||
    first >= 224
  );
}

/**
 * 判断 IPv6 是否私网
 * @param {string} host 地址
 * @returns {boolean} 是否私网
 */
function isPrivateIpv6(host) {
  const value = host.toLowerCase();
  return (
    value === '::1' ||
    value === '::' ||
    value.startsWith('::ffff:') ||
    value.startsWith('fc') ||
    value.startsWith('fd') ||
    value.startsWith('fe80') ||
    value.startsWith('ff')
  );
}

/**
 * 判断主机名是否私网
 * @param {string} hostname 主机名
 * @returns {boolean} 是否私网
 */
function isPrivateHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return true;
  }
  if (host === 'localhost' || host === 'localhost.localdomain') {
    return true;
  }
  const family = net.isIP(host);
  if (family === 4) {
    return isPrivateIpv4(host);
  }
  if (family === 6) {
    return isPrivateIpv6(host);
  }
  return PRIVATE_SUFFIXES.some(
    (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
  );
}

/**
 * 校验下载地址
 * @param {unknown} rawUrl 原始地址
 * @param {boolean} allowPrivate 是否允许私网
 * @returns {URL} 解析后的地址
 */
function validateUrl(rawUrl, allowPrivate) {
  if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > 8192) {
    throw new HostError('invalid-url', '下载地址不合法');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HostError('invalid-url', '下载地址无法解析');
  }
  if (!ALLOWED_SCHEMES.has(parsed.protocol)) {
    throw new HostError('unsupported-protocol', '不支持的下载协议');
  }
  if (parsed.username || parsed.password) {
    throw new HostError('invalid-url', '下载地址不允许携带凭据');
  }
  if (parsed.protocol === 'magnet:') {
    const xt = parsed.searchParams.get('xt') || '';
    if (!/^urn:(btih|btmh):/i.test(xt)) {
      throw new HostError('invalid-url', '磁力链接缺少有效参数');
    }
    return parsed;
  }
  if (!allowPrivate && isPrivateHost(parsed.hostname)) {
    throw new HostError('private-url', '拒绝私网地址');
  }
  return parsed;
}

/**
 * 挑选可用的来源页面地址
 * 仅接受无凭据、非私网的 http(s) 地址；about:/blob: 等协议静默丢弃，
 * 与桌面端 sanitizeReferer 的宽松处理保持一致
 * @param {unknown} value 原始来源页面
 * @returns {string|undefined} 可用的来源页面
 */
function pickHttpReferrer(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return undefined;
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return undefined;
  }
  if (parsed.username || parsed.password) {
    return undefined;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return undefined;
  }
  if (isPrivateHost(parsed.hostname)) {
    return undefined;
  }
  return value;
}

/**
 * 校验安全请求头
 * @param {unknown} headers 原始请求头
 * @returns {Record<string, string>} 安全请求头
 */
function validateHeaders(headers) {
  if (!headers) {
    return undefined;
  }
  if (typeof headers !== 'object' || Array.isArray(headers)) {
    throw new HostError('protocol', '请求头格式不合法');
  }
  const entries = Object.entries(headers);
  if (entries.length > 8) {
    throw new HostError('protocol', '请求头数量超出限制');
  }
  const safe = {};
  for (const [rawName, rawValue] of entries) {
    const name = String(rawName).toLowerCase();
    if (!SAFE_HEADERS.has(name) || typeof rawValue !== 'string') {
      continue;
    }
    if (!rawValue || rawValue.length > 1024 || /[\r\n]/.test(rawValue)) {
      throw new HostError('protocol', '请求头内容不合法');
    }
    safe[name] = rawValue;
  }
  return Object.keys(safe).length > 0 ? safe : undefined;
}

/**
 * 校验 Cookie 列表
 * @param {unknown} cookies 原始 Cookie
 * @returns {Array<{name: string, value: string}>} 安全 Cookie
 */
function validateCookies(cookies) {
  if (!cookies) {
    return undefined;
  }
  if (!Array.isArray(cookies) || cookies.length > 100) {
    throw new HostError('protocol', 'Cookie 格式不合法');
  }
  const result = [];
  for (const item of cookies) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const name = typeof item.name === 'string' ? item.name : '';
    const value = typeof item.value === 'string' ? item.value : '';
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name) || value.length > 4096) {
      continue;
    }
    if (/[;\r\n]/.test(value)) {
      continue;
    }
    result.push({ name, value });
  }
  return result.length > 0 ? result : undefined;
}

/**
 * 校验媒体流信息
 * @param {unknown} media 原始媒体信息
 * @param {URL} parsedUrl 下载地址
 * @returns {object|undefined} 安全媒体信息
 */
function validateMedia(media, parsedUrl) {
  if (!media) {
    return undefined;
  }
  if (typeof media !== 'object' || Array.isArray(media)) {
    throw new HostError('protocol', '媒体流信息格式不合法');
  }
  if (media.kind !== 'hls' && media.kind !== 'dash') {
    throw new HostError('media-unsupported', '媒体流类型不受支持');
  }
  if (media.drm === true || media.encrypted === true) {
    throw new HostError('media-protected', '不支持 DRM 或加密媒体流');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new HostError('media-unsupported', '媒体流仅支持 HTTP 或 HTTPS');
  }
  const suffix = media.kind === 'hls' ? '.m3u8' : '.mpd';
  if (!parsedUrl.pathname.toLowerCase().endsWith(suffix)) {
    throw new HostError('media-unsupported', '媒体地址不是受支持的清单');
  }
  const safe = { kind: media.kind };
  if (
    media.playlistType === 'master' ||
    media.playlistType === 'media' ||
    media.playlistType === 'unknown'
  ) {
    safe.playlistType = media.playlistType;
  }
  if (typeof media.masterUrl === 'string' && media.masterUrl.length <= 8192) {
    const master = validateUrl(media.masterUrl, false);
    if (!master.pathname.toLowerCase().endsWith(suffix)) {
      throw new HostError('media-unsupported', '媒体主清单地址不合法');
    }
    safe.masterUrl = media.masterUrl;
  }
  if (
    typeof media.variantCount === 'number' &&
    Number.isInteger(media.variantCount) &&
    media.variantCount >= 0 &&
    media.variantCount <= 1000
  ) {
    safe.variantCount = media.variantCount;
  }
  return safe;
}

/**
 * 校验提交消息
 * @param {object} message 消息
 * @param {object} config 主机配置
 * @param {{origin: string}} caller 调用方
 * @returns {object} 安全提交内容
 */
function validateSubmitMessage(message, config, caller) {
  if (!message || message.type !== 'submit') {
    throw new HostError('protocol', '消息类型不合法');
  }
  const requestId = typeof message.requestId === 'string' ? message.requestId : '';
  if (!requestId || requestId.length > 128) {
    throw new HostError('protocol', '请求标识不合法');
  }
  const token = typeof message.token === 'string' ? message.token : '';
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) {
    throw new HostError('invalid-token', '访问令牌不合法');
  }
  const port = Number(message.bridgePort);
  if ((config.bridgePorts || []).indexOf(port) < 0) {
    throw new HostError('bridge-unavailable', '桥接端口不在允许范围');
  }
  if (!message.payload || typeof message.payload !== 'object' || Array.isArray(message.payload)) {
    throw new HostError('protocol', '下载内容不合法');
  }
  const payload = message.payload;
  const parsedUrl = validateUrl(payload.url, false);
  const media = validateMedia(payload.media, parsedUrl);
  const filename =
    typeof payload.filename === 'string' && payload.filename.length <= 180
      ? payload.filename
      : undefined;
  const referrer = pickHttpReferrer(payload.referrer);
  const userAgent =
    typeof payload.userAgent === 'string' &&
    payload.userAgent.length <= 512 &&
    !/[\r\n]/.test(payload.userAgent)
      ? payload.userAgent
      : undefined;
  return {
    requestId,
    token,
    port,
    origin: caller.origin,
    payload: {
      url: parsedUrl.toString(),
      filename,
      referrer,
      userAgent,
      headers: validateHeaders(payload.headers),
      cookies: validateCookies(payload.cookies),
      media,
      submitId:
        typeof payload.submitId === 'string' && payload.submitId.length <= 128
          ? payload.submitId
          : undefined,
    },
  };
}

module.exports = {
  DEFAULT_MAX_BYTES,
  HostError,
  createFrameDecoder,
  encodeFrame,
  isChromiumOrigin,
  isFirefoxExtensionId,
  isFirefoxOrigin,
  isPrivateHost,
  validateCaller,
  validateCookies,
  validateHeaders,
  validateMedia,
  validateSubmitMessage,
  validateUrl,
};
