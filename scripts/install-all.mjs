#!/usr/bin/env node
/**
 * install-all.mjs
 *
 * 一键安装入口（替代 package.json 中的 install:all）：
 *   1. 自动检测本地代理（默认 127.0.0.1:10808）
 *   2. 代理可用 → 设置 HTTP_PROXY/HTTPS_PROXY，并配置 git SSH 经代理连接
 *   3. 代理不可用 → 直连（不配置代理，SSH 连接器自动回退直连）
 *   4. 依次执行 pnpm install 与 pnpm run rebuild-all
 *
 * 用法：
 *   pnpm run install:all               # 默认代理端口 10808
 *   node scripts/install-all.mjs --port 7890
 */

import { execSync, spawnSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..');
const SSH_CONNECT_SCRIPT = join(__dirname, 'ssh-proxy-connect.mjs');

// 本地代理默认值
const PROXY_HOST = '127.0.0.1';
const DEFAULT_PROXY_PORT = 10808;

// ~/.ssh/config 中本脚本管理的 Host 块标记
const SSH_BLOCK_START = '# >>> yuan-platform install-all: github.com proxy >>>';
const SSH_BLOCK_END = '# <<< yuan-platform install-all: github.com proxy <<<';

/**
 * 解析命令行代理端口参数
 * @returns {number} 端口号
 */
function parsePort() {
  const idx = process.argv.indexOf('--port');
  if (idx !== -1 && process.argv[idx + 1]) {
    const p = parseInt(process.argv[idx + 1], 10);
    if (!Number.isNaN(p) && p > 0 && p < 65536) return p;
  }
  return DEFAULT_PROXY_PORT;
}

/**
 * 检测本地代理端口是否可用
 * @param {number} port - 代理端口
 * @returns {Promise<boolean>}
 */
function checkProxyAvailable(port) {
  return new Promise((resolve) => {
    // 注意：createConnection 的 timeout 是空闲超时，不能用它做连接超时判断
    const socket = createConnection({ host: PROXY_HOST, port });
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
 * 在 ~/.ssh/config 中写入/更新 github.com 的 ProxyCommand（幂等）
 * 仅当不存在其它非本脚本管理的 Host github.com 块时才写入。
 * @param {number} port - 代理端口（写入连接器引用，连接器运行时再探测）
 */
function ensureSshConfig(port) {
  const sshDir = join(homedir(), '.ssh');
  const sshConfigPath = join(sshDir, 'config');

  // 构造本脚本管理的 Host 块
  const block = [
    SSH_BLOCK_START,
    'Host github.com',
    '    HostName github.com',
    '    User git',
    `    ProxyCommand "${process.execPath}" "${SSH_CONNECT_SCRIPT.replace(/\\/g, '/')}" ${port} %h %p`,
    SSH_BLOCK_END,
  ].join('\n');

  // 已有配置时读取，否则从空开始
  let content = '';
  if (existsSync(sshConfigPath)) {
    content = readFileSync(sshConfigPath, 'utf8');
  }

  // 若已存在本脚本管理的块 → 替换
  if (content.includes(SSH_BLOCK_START)) {
    const start = content.indexOf(SSH_BLOCK_START);
    const end = content.indexOf(SSH_BLOCK_END) + SSH_BLOCK_END.length;
    content = `${content.slice(0, start)}${block}\n${content.slice(end)}`;
  } else if (/^Host\s+github\.com\s*$/m.test(content)) {
    // 存在其它配置的 github.com Host 块 → 不覆盖，仅提示
    console.log('\x1b[33m⚠️  ~/.ssh/config 已存在 github.com 配置，跳过 SSH 代理配置（如需覆盖请手动处理）\x1b[0m');
    return;
  } else {
    // 追加新块
    const prefix = content && !content.endsWith('\n') ? '\n' : '';
    content = `${content}${prefix}${block}\n`;
  }

  mkdirSync(sshDir, { recursive: true });
  writeFileSync(sshConfigPath, content, 'utf8');
  console.log('\x1b[32m🔑 已配置 ~/.ssh/config: github.com 经本地代理（代理不可用时自动直连）\x1b[0m');
}

/**
 * 执行命令（继承当前进程 env，代理变量已注入）
 * @param {string} cmd - 命令
 * @param {string[]} args - 参数
 * @returns {boolean} 是否成功
 */
function run(cmd, args) {
  const result = spawnSync(cmd, args, {
    cwd: PROJECT_ROOT,
    env: process.env,
    stdio: 'inherit',
    shell: true,
    encoding: 'utf8',
  });
  return result.status === 0;
}

/* 主流程 */
const port = parsePort();
const proxyUrl = `http://${PROXY_HOST}:${port}`;

// 代理端口探测本身即可区分环境：本地 10808 可达 → 走代理；不可达（含 CI）→ 直连
const useProxy = await checkProxyAvailable(port);

if (useProxy) {
  console.log(`\x1b[32m🔌 检测到本地代理 ${proxyUrl}，依赖安装与 git SSH 将走代理\x1b[0m`);
  process.env.HTTP_PROXY = proxyUrl;
  process.env.HTTPS_PROXY = proxyUrl;
  process.env.http_proxy = proxyUrl;
  process.env.https_proxy = proxyUrl;
  ensureSshConfig(port);
} else {
  console.log('\x1b[33m⚠️ 未检测到本地代理，使用直连（不配置 git SSH 代理）\x1b[0m');
}

/* pnpm install */
if (!run('pnpm', ['install'])) {
  console.error('\x1b[31m❌ pnpm install 失败\x1b[0m');
  process.exit(1);
}

/* rebuild-all */
if (!run('pnpm', ['run', 'rebuild-all'])) {
  console.error('\x1b[31m❌ pnpm run rebuild-all 失败\x1b[0m');
  process.exit(1);
}

console.log('\x1b[32m✅ install:all 完成\x1b[0m');
