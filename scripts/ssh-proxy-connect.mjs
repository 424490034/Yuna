#!/usr/bin/env node
/**
 * ssh-proxy-connect.mjs
 *
 * OpenSSH ProxyCommand 助手：本地代理可用时走 HTTP CONNECT 隧道，否则直连目标主机。
 * 由 ~/.ssh/config 的 ProxyCommand 调用，实现「有代理走代理，没有直连」。
 *
 * 用法（在 ~/.ssh/config 中配置）：
 *   Host github.com
 *     ProxyCommand node <本脚本绝对路径> %h %p
 */

import { createConnection } from 'node:net';

// 本地代理（与 download-bundled-ffmpeg.mjs 保持一致）
const PROXY_HOST = '127.0.0.1';

// 命令行参数：<代理端口> <目标主机> <目标端口>（由 ~/.ssh/config 的 ProxyCommand 传入）
const PROXY_PORT = parseInt(process.argv[2], 10) || 10808;
const host = process.argv[3];
const port = process.argv[4] || '22';

/**
 * 检测本地代理端口是否可用
 * @returns {Promise<boolean>}
 */
function checkProxyAvailable() {
  return new Promise((resolve) => {
    // 注意：createConnection 的 timeout 是空闲超时，不能用它做连接超时判断
    const socket = createConnection({ host: PROXY_HOST, port: PROXY_PORT });
    let done = false;

    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve(false);
      }
    }, 2000);

    socket.on('connect', () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        socket.destroy();
        resolve(true);
      }
    });
    socket.on('error', () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(false);
      }
    });
  });
}

/**
 * 建立 HTTP CONNECT 隧道（经本地代理）
 */
function connectViaProxy() {
  const socket = createConnection({ host: PROXY_HOST, port: PROXY_PORT });
  let buffer = '';

  socket.on('connect', () => {
    socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n\r\n`);
  });

  socket.on('data', (chunk) => {
    buffer += chunk.toString('latin1');
    const headerEnd = buffer.indexOf('\r\n\r\n');
    if (headerEnd === -1) return;

    const statusLine = buffer.slice(0, buffer.indexOf('\r\n'));
    if (!/^HTTP\/1\.[01] 200/.test(statusLine)) {
      process.stderr.write(`[ssh-proxy-connect] 代理 CONNECT 失败: ${statusLine}\n`);
      process.exit(1);
    }

    // 隧道已建立，剥离 HTTP 响应头后透传
    const rest = Buffer.from(buffer.slice(headerEnd + 4), 'latin1');
    socket.removeAllListeners('data');
    if (rest.length > 0) socket.unshift(rest);
    pipe(socket);
  });

  socket.on('error', (err) => {
    process.stderr.write(`[ssh-proxy-connect] 代理连接失败: ${err.message}\n`);
    process.exit(1);
  });
}

/**
 * 直连目标主机
 */
function connectDirect() {
  const socket = createConnection({ host, port: Number(port) || 22 });
  socket.on('connect', () => pipe(socket));
  socket.on('error', (err) => {
    process.stderr.write(`[ssh-proxy-connect] 直连 ${host}:${port} 失败: ${err.message}\n`);
    process.exit(1);
  });
}

/**
 * 双向透传 stdin/stdout 与 TCP socket
 * @param {import('node:net').Socket} socket
 */
function pipe(socket) {
  socket.pipe(process.stdout);
  process.stdin.pipe(socket);
  socket.on('close', () => process.exit(0));
  process.stdin.on('error', () => {});
}

/* 主流程：代理可用走代理，否则直连 */
const useProxy = await checkProxyAvailable();
if (useProxy) {
  connectViaProxy();
} else {
  connectDirect();
}
