import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import core from './host-core.js';

/** 当前文件目录 */
const HOST_DIR = path.dirname(fileURLToPath(import.meta.url));

/** 主机配置路径 */
const CONFIG_PATH = path.join(HOST_DIR, 'host-config.json');

/** 桥接请求超时 */
const BRIDGE_TIMEOUT_MS = 15000;

/** 桥接响应最大字节数 */
const BRIDGE_RESPONSE_LIMIT = 256 * 1024;

/**
 * 写入诊断日志
 * @param {string} message 内容
 */
function log(message) {
  process.stderr.write('[yuna-native-host] ' + message + '\n');
}

/**
 * 写入响应帧
 * @param {object} value 响应内容
 */
function writeMessage(value) {
  try {
    process.stdout.write(core.encodeFrame(value));
  } catch (error) {
    log('响应编码失败: ' + (error && error.code ? error.code : 'unknown'));
    process.exitCode = 1;
  }
}

/**
 * 读取主机配置
 * @returns {object|null} 配置
 */
function readConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * 请求本地桥
 * @param {object} config 主机配置
 * @param {string} route 路由
 * @param {{token?: string, origin: string, body?: object}} options 请求参数
 * @returns {Promise<{status: number, body: object|null}>} 响应
 */
function requestBridge(config, route, options) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(options.body || {}), 'utf8');
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': String(payload.length),
      Origin: options.origin,
      Accept: 'application/json',
      Connection: 'close',
    };
    if (options.token) {
      headers.Authorization = 'Bearer ' + options.token;
    }
    const request = http.request(
      {
        host: config.bridgeHost || '127.0.0.1',
        port: options.port || config.bridgePorts[0],
        path: route,
        method: 'POST',
        headers,
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > BRIDGE_RESPONSE_LIMIT) {
            request.destroy(new Error('response-too-large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch {
            body = null;
          }
          resolve({ status: response.statusCode || 0, body });
        });
      },
    );
    request.setTimeout(BRIDGE_TIMEOUT_MS, () => {
      request.destroy(new Error('bridge-timeout'));
    });
    request.on('error', reject);
    request.write(payload);
    request.end();
  });
}

/**
 * 处理探活消息
 * @param {object} message 消息
 * @param {object} config 配置
 * @param {{origin: string}} caller 调用方
 * @returns {Promise<object>} 响应
 */
async function handlePing(message, config, caller) {
  if (Number(message.protocolVersion) !== Number(config.protocolVersion)) {
    return {
      type: 'pong',
      ok: false,
      reason: 'version-mismatch',
      protocolVersion: config.protocolVersion,
    };
  }
  const token = typeof message.token === 'string' ? message.token : '';
  const result = {
    type: 'pong',
    ok: true,
    protocolVersion: config.protocolVersion,
    bridgeAvailable: false,
    authenticated: false,
  };
  if (token && !/^[A-Za-z0-9_-]{20,128}$/.test(token)) {
    return { ...result, ok: false, reason: 'invalid-token' };
  }
  const requestedPort = Number(message.bridgePort);
  const port =
    (config.bridgePorts || []).indexOf(requestedPort) >= 0
      ? requestedPort
      : config.bridgePorts[0];
  try {
    const response = await requestBridge(config, '/health', {
      token: token || undefined,
      origin: caller.origin,
      port: port,
      body: {},
    });
    result.bridgeAvailable = response.status === 200;
    result.authenticated = Boolean(response.body && response.body.authenticated);
    return result;
  } catch {
    return result;
  }
}

/**
 * 处理提交消息
 * @param {object} message 消息
 * @param {object} config 配置
 * @param {{origin: string}} caller 调用方
 * @returns {Promise<object>} 响应
 */
async function handleSubmit(message, config, caller) {
  const requestId =
    message && typeof message.requestId === 'string' ? message.requestId : '';
  let input;
  try {
    input = core.validateSubmitMessage(message, config, caller);
  } catch (error) {
    return {
      type: 'submit.result',
      requestId,
      ok: false,
      reason: error.reason || error.code || 'protocol',
      message: error.message,
    };
  }
  try {
    const response = await requestBridge(config, '/download/submit', {
      token: input.token,
      origin: input.origin,
      port: input.port,
      body: input.payload,
    });
    if (response.status >= 200 && response.status < 300) {
      return {
        type: 'submit.result',
        requestId: input.requestId,
        ok: true,
        result: response.body || {},
      };
    }
    const info = (response.body && response.body.error) || {};
    return {
      type: 'submit.result',
      requestId: input.requestId,
      ok: false,
      status: response.status,
      reason: info.reason || info.code || 'protocol',
      message: info.message || '桥接提交失败',
    };
  } catch (error) {
    return {
      type: 'submit.result',
      requestId: input.requestId,
      ok: false,
      reason: 'bridge-unavailable',
      message: error && error.message ? error.message : '本地桥不可用',
    };
  }
}

/**
 * 处理单条消息
 * @param {unknown} message 消息
 * @param {object} config 配置
 * @param {string} callerArg 调用方参数
 */
async function handleMessage(message, config, callerArg) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    writeMessage({ type: 'error', code: 'protocol', message: '消息格式不合法' });
    return;
  }
  if (message.type === 'ping') {
    const caller = core.validateCaller(callerArg, message.origin, config);
    writeMessage(await handlePing(message, config, caller));
    return;
  }
  if (message.type === 'submit') {
    const caller = core.validateCaller(callerArg, message.origin, config);
    writeMessage(await handleSubmit(message, config, caller));
    return;
  }
  writeMessage({ type: 'error', code: 'unsupported-message', message: '不支持的消息类型' });
}

/**
 * 启动原生消息主机
 */
function main() {
  const config = readConfig();
  if (!config || !config.hostName) {
    writeMessage({ type: 'error', code: 'config-missing', message: '主机配置缺失' });
    process.exit(1);
  }
  const callerArg = process.argv[2] || '';
  const decoder = core.createFrameDecoder({ maxBytes: core.DEFAULT_MAX_BYTES });
  let chain = Promise.resolve();
  /**
   * 串行处理消息
   * @param {unknown} message 消息
   */
  const enqueue = (message) => {
    chain = chain
      .then(() => handleMessage(message, config, callerArg))
      .catch((error) => {
        writeMessage({
          type: 'error',
          code: (error && (error.reason || error.code)) || 'host-error',
          message: error && error.message ? error.message : '主机处理失败',
        });
      });
  };
  process.stdin.on('data', (chunk) => {
    let messages;
    try {
      messages = decoder.push(chunk);
    } catch (error) {
      writeMessage({
        type: 'error',
        code: (error && error.code) || 'invalid-frame',
        message: error && error.message ? error.message : '消息帧不合法',
      });
      process.exitCode = 1;
      process.stdin.pause();
      setTimeout(() => process.exit(1), 10);
      return;
    }
    messages.forEach(enqueue);
  });
  process.stdin.on('end', () => {
    chain.finally(() => process.exit(process.exitCode || 0));
  });
  process.stdin.on('error', () => {
    process.exit(1);
  });
}

process.on('uncaughtException', (error) => {
  log('未捕获错误: ' + (error && error.message ? error.message : 'unknown'));
  process.exit(1);
});

main();
