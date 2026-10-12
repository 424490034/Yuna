#!/usr/bin/env node
/**
 * install-all.mjs
 *
 * 一键安装入口（替代 package.json 中的 install:all），覆盖项目全部依赖安装环节：
 *   1. 自动检测本地代理（默认 127.0.0.1:10808）
 *   2. 代理可用 → 设置 HTTP_PROXY/HTTPS_PROXY，并配置 git SSH 经代理连接
 *   3. 代理不可用 → 直连（不配置代理，SSH 连接器自动回退直连）
 *   4. pnpm install（根依赖，含 postinstall 的 dsh-bridge 构建与 husky）
 *   5. pnpm run rebuild-all（better-sqlite3 electron-rebuild + src 原生模块 node-gyp）
 *   6. pnpm run binaries:download（rg/uv/mise/bun，脚本自带版本标记幂等；不用 download:binaries，其会串联无幂等的 ffmpeg 全量下载）
 *   7. pnpm run install:exe（Windows: ffmpeg/ffprobe/ncmdump-go → assets/，产物齐全时跳过）
 *   8. pnpm run agent-browser:download（当前平台 agent-browser，已存在时跳过）
 *   9. pnpm run skills:update（预热预装技能缓存，打包步骤只读该缓存）
 *   10. node scripts/bundle-omp.mjs（OMP staging 依赖经捆绑 Bun 安装 + natives 缺失自修复 + 产物握手自检）
 *
 * 用法：
 *   pnpm run install:all               # 默认代理端口 10808
 *   node scripts/install-all.mjs --port 7890
 */

import { spawnSync } from 'node:child_process';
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

// 仓库内应用运行时加载的原生模块名（src/binding.gyp 的 target_name）
const NATIVE_MODULE_PROBE = 'web-manage-pci.node';

/**
 * 探测是否有进程加载了仓库内的 src 原生模块
 * 已加载的 .node 映像在 Windows 上不可删除，node-gyp 清理 src/build 会报 EBUSY，
 * 导致 rebuild-all 中断并把 node_modules 与原生产物留在不一致状态。
 * @param {string} moduleName - 原生模块文件名
 * @returns {boolean} 是否存在占用进程
 */
function isNativeModuleLoaded(moduleName) {
  if (process.platform !== 'win32') return false;

  const result = spawnSync('tasklist', ['/m', moduleName, '/FO', 'CSV', '/NH'], {
    encoding: 'utf8',
  });

  // 命中时输出形如 "yuna.exe","249368","web-manage-pci.node"；未命中为本地化提示语
  return typeof result.stdout === 'string' && result.stdout.includes(moduleName);
}

/* 主流程 */
const port = parsePort();
const proxyUrl = `http://${PROXY_HOST}:${port}`;

// 前置门禁：应用未退出时直接失败，避免安装到一半才报错
if (isNativeModuleLoaded(NATIVE_MODULE_PROBE)) {
  console.error(
    `\x1b[31m❌ 检测到正在运行的 Yuna/Electron 已加载 ${NATIVE_MODULE_PROBE}\x1b[0m`,
  );
  console.error('\x1b[33m   已加载的原生模块会被进程锁定，node-gyp 无法清理 src/build（EBUSY）。\x1b[0m');
  console.error('\x1b[33m   请先完全退出 Yuna（含 IDE 窗口）后重新执行 pnpm install:all。\x1b[0m');
  process.exit(1);
}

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

/* bundled 二进制（rg/uv/mise/bun），脚本自带版本标记，已安装时自动跳过 */
if (!run('pnpm', ['run', 'binaries:download'])) {
  console.error('\x1b[31m❌ bundled 二进制下载失败（rg/uv/mise/bun）\x1b[0m');
  process.exit(1);
}

/* Windows 运行时二进制（ffmpeg/ffprobe/ncmdump-go → assets/），产物齐全时跳过 */
if (process.platform === 'win32') {
  const assetBinaries = ['video.exe', 'ffprobe.exe', 'ncmdump-go.exe'];
  const assetsReady = assetBinaries.every((name) => existsSync(join(PROJECT_ROOT, 'assets', name)));
  if (assetsReady) {
    console.log('\x1b[33m⏭️  assets 下 ffmpeg/ffprobe/ncmdump-go 已存在，跳过下载\x1b[0m');
  } else if (!run('pnpm', ['run', 'install:exe'])) {
    console.error('\x1b[31m❌ ffmpeg/ffprobe/ncmdump-go 下载失败\x1b[0m');
    process.exit(1);
  }
}

/* agent-browser 二进制（当前平台）—— 已暂停自动下载：
 * 当前代码尚未实际使用 agent-browser（仅 IDE 存在 partition 名引用与 mock），
 * 故从 install:all 流程中移除，避免每次安装重复下载。
 * 恢复方式：取消下方注释即可；也可手动执行 `pnpm run agent-browser:download`。
 */
// const agentBrowserName = process.platform === 'win32' ? 'agent-browser.exe' : 'agent-browser';
// const agentBrowserPath = join(
//   PROJECT_ROOT,
//   'resources',
//   'bin',
//   `${process.platform}-${process.arch}`,
//   agentBrowserName,
// );
// if (existsSync(agentBrowserPath)) {
//   console.log(`\x1b[33m⏭️  agent-browser 已存在，跳过下载: ${agentBrowserPath}\x1b[0m`);
// } else if (!run('pnpm', ['run', 'agent-browser:download'])) {
//   console.error('\x1b[31m❌ agent-browser 下载失败\x1b[0m');
//   process.exit(1);
// }

/* 预装技能缓存（build/.preinstalled-skills-cache），打包步骤只读该缓存，缺失会直接报错 */
if (!run('pnpm', ['run', 'skills:update'])) {
  console.error('\x1b[31m❌ 预装技能缓存更新失败\x1b[0m');
  process.exit(1);
}

/* OMP Worker staging 依赖（捆绑 Bun 安装，natives 缺失自动修复并完成产物握手自检） */
if (!run('node', ['scripts/bundle-omp.mjs'])) {
  console.error('\x1b[31m❌ OMP Worker 依赖安装/自检失败\x1b[0m');
  process.exit(1);
}

console.log('\x1b[32m✅ install:all 完成\x1b[0m');
