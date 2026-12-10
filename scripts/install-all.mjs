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
 *   7. 构建 Rust 内置 addon（默认 local 档位；依赖 bun，需先于 OMP Worker 打包）
 *   8. pnpm run install:exe（Windows: ffmpeg/ffprobe/ncmdump-go → assets/，产物齐全时跳过）
 *   9. pnpm run agent-browser:download（当前平台 agent-browser，已存在时跳过）
 *   10. pnpm run skills:update（预热预装技能缓存，打包步骤只读该缓存）
 *   11. pnpm run tokenizer:tables（国产四族 tokenizer 词表下载 + SHA-256 校验，已就位时自动跳过）
 *   12. node scripts/prepare-filee.mjs（Filee 内置 CLI 下载解压到 resources/filee/，已就位自动跳过）
 *   13. node scripts/bundle-ide-tool.mjs（OMP staging 依赖经捆绑 Bun 安装 + natives 缺失自修复 + 产物握手自检）
 *   14. node scripts/build-open-agent-docs.mjs（文档服务 open-agent-docs：macOS/Linux 下载官方产物并校验，
 *       Windows 无官方产物从固定 tag 源码编译；产物已就位时跳过）
 *
 * 用法：
 *   pnpm run install:all               # 默认代理端口 10808
 *   node scripts/install-all.mjs --port 7890
 */

import { spawnSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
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

// 本仓库原生模块的构建产物路径（src/binding.gyp 的 target_name + node-gyp 产物目录）
const NATIVE_MODULE_ARTIFACT = join(
  PROJECT_ROOT,
  'src',
  'build',
  'Release',
  'web-manage-pci.node',
);

/**
 * 探测本仓库的原生模块构建产物是否正被进程占用
 * 判定对象是产物文件本身能否以写模式打开，而不是「是否存在加载了同名模块的进程」：
 * 后者只看模块文件名、不看路径，会把其它安装目录（如生产包 resources/native 下的副本）
 * 误判成本仓库的占用者，从而拦下本可正常执行的安装。
 * 已加载的 .node 映像在 Windows 上不允许再以写模式打开，故 open('r+') 抛 EBUSY/EPERM；
 * 产物被其占用时 node-gyp 无法清理 src/build，rebuild-all 会中断并把 node_modules
 * 与原生产物留在不一致状态。
 * @param {string} artifactPath - 原生模块构建产物路径
 * @returns {boolean} 产物是否被占用
 */
function isNativeModuleLocked(artifactPath) {
  // 产物不存在（尚未构建）时无占用可言
  if (!existsSync(artifactPath)) return false;

  let fd;
  try {
    fd = openSync(artifactPath, 'r+');
    return false;
  } catch (error) {
    // Windows 已加载映像为 EBUSY/EPERM，极少数情况为 EACCES；其余错误视为未占用
    const code = error && error.code;
    return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/* 主流程 */
const port = parsePort();
const proxyUrl = `http://${PROXY_HOST}:${port}`;

// 前置门禁：本仓库的原生产物被占用时直接失败，避免安装到一半才报错
if (isNativeModuleLocked(NATIVE_MODULE_ARTIFACT)) {
  console.error('\x1b[31m❌ 本仓库的原生模块产物正被进程占用\x1b[0m');
  console.error(`\x1b[33m   ${NATIVE_MODULE_ARTIFACT}\x1b[0m`);
  console.error('\x1b[33m   已加载的原生模块会被进程锁定，node-gyp 无法清理 src/build（EBUSY）。\x1b[0m');
  console.error('\x1b[33m   请退出从本仓库启动的 Yuna/Electron（含 IDE 窗口）后重新执行 pnpm install:all。\x1b[0m');
  console.error('\x1b[33m   注意：其它安装目录（如生产包）加载的同名模块不影响本仓库构建。\x1b[0m');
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

/* Rust 内置 addon 构建（默认 local 档位，加快本地迭代）
 * 依赖上一步的捆绑 bun，且产物经 build/ide/vendor 供 OMP Worker 打包消费，必须早于 bundle-ide-tool */
if (!run('pnpm', ['exec', 'tsx', 'scripts/ide-rust/build.ts'])) {
  console.error('\x1b[31m❌ Rust 内置 addon 构建失败\x1b[0m');
  process.exit(1);
}

/* Rust 内置 addon 加载校验：构建后立即 dlopen 探测导出与版本 stamp，失败即终止安装 */
if (!run('pnpm', ['exec', 'tsx', 'scripts/ide-rust/verify.ts'])) {
  console.error('\x1b[31m❌ Rust 内置 addon 加载校验失败\x1b[0m');
  process.exit(1);
}

/* Windows 运行时二进制（ncmdump-go → assets/），产物齐全时跳过
 * info ffmpeg/ffprobe 不再随包分发：运行时复用 Filee 转换内核引擎或系统 ffmpeg */
if (process.platform === 'win32') {
  const assetBinaries = ['ncmdump-go.exe'];
  const assetsReady = assetBinaries.every((name) => existsSync(join(PROJECT_ROOT, 'assets', name)));
  if (assetsReady) {
    console.log('\x1b[33m⏭️  assets 下 ncmdump-go 已存在，跳过下载\x1b[0m');
  } else if (!run('pnpm', ['run', 'install:exe'])) {
    console.error('\x1b[31m❌ ncmdump-go 下载失败\x1b[0m');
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

/* 国产四族 tokenizer 词表（下载 + SHA-256 校验，已就位时自动跳过）
 * 词表不入版本库，打包 afterPack 只从本地缓存复制；缺失时打包出警告且运行期降级近似计数。
 * 失败不中断安装（部分网络环境下词表源站不可达），仅提示按需手动补装。 */
if (!run('pnpm', ['run', 'tokenizer:tables'])) {
  console.warn('\x1b[33m⚠️ tokenizer 词表下载失败（部分网络环境源站不可达属预期）\x1b[0m');
  console.warn('\x1b[33m   缺表时国产四族 token 计数将降级为近似计数；可联网后执行 pnpm run tokenizer:tables 补装。\x1b[0m');
}

/* Filee 内置 CLI（下载 Filee Portable + SHA256 校验 + 解压到 resources/filee/，已就位自动跳过）
 * 供 package:win:all 打进安装包 extraResources；失败不中断安装（可后续单独执行 pnpm run prepare:filee 补装）。 */
if (!run('node', ['scripts/prepare-filee.mjs'])) {
  console.warn('\x1b[33m⚠️ Filee 内置 CLI 准备失败（网络源不可达属预期），可后续执行 pnpm run prepare:filee 补装\x1b[0m');
}

/* OMP Worker staging 依赖（捆绑 Bun 安装，natives 缺失自动修复并完成产物握手自检） */
if (!run('node', ['scripts/bundle-ide-tool.mjs'])) {
  console.error('\x1b[31m❌ OMP Worker 依赖安装/自检失败\x1b[0m');
  process.exit(1);
}

/* Chromium 合并扩展合成：v2 侧边栏 + 下载接管，开发与打包共用该产物 */
if (!run('node', ['scripts/compose-merged-browser-relay-extension.mjs'])) {
  console.warn('\x1b[33m⚠️ Chromium 合并扩展合成失败，开发模式将回退弹出式源；可稍后执行 pnpm run gen:browser-relay-merged\x1b[0m');
}

/* 文档服务 open-agent-docs（资料库-文档；osa-server 启动时按同目录找它）
 * macOS/Linux 下载官方产物并校验 SHA256；Windows 上游没有产物，从固定 tag 源码编译（已就位时跳过）。 */
if (!run('node', ['scripts/build-open-agent-docs.mjs'])) {
  console.error('\x1b[31m❌ 文档服务 open-agent-docs 准备失败\x1b[0m');
  process.exit(1);
}

console.log('\x1b[32m✅ install:all 完成\x1b[0m');
