/**
 * Git 代理跨平台管理脚本
 *
 * 作用：推送 GitHub 前设置代理，推送后重置代理
 * 用法：
 *   pnpm run proxy:set     # 设置代理（默认 10808）
 *   pnpm run proxy:set -- --port 7890  # 自定义端口
 *   pnpm run proxy:reset   # 重置代理
 *   pnpm run proxy:status  # 查看当前代理状态
 *
 * 适用场景：国内访问 GitHub 需走代理，但 Gitee 不需要
 */

import { execSync } from 'node:child_process';

/**
 * 执行 git config 命令
 * @param {string} cmd - git config 子命令
 * @returns {string} 输出
 */
function gitConfig(cmd) {
  try {
    return execSync(`git config ${cmd}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

/**
 * 解析命令行端口参数
 * @returns {number} 端口号
 */
function parsePort() {
  const idx = process.argv.indexOf('--port');
  if (idx !== -1 && process.argv[idx + 1]) {
    const p = parseInt(process.argv[idx + 1], 10);
    if (!Number.isNaN(p) && p > 0 && p < 65536) return p;
  }
  return 10808;
}

/**
 * 设置全局 git 代理
 */
function setProxy() {
  const port = parsePort();
  const proxyUrl = `http://127.0.0.1:${port}`;
  gitConfig(`--global http.proxy ${proxyUrl}`);
  gitConfig(`--global https.proxy ${proxyUrl}`);
  console.log(`\x1b[32m✅ Git 代理已设置: ${proxyUrl}\x1b[0m`);
  console.log(`\x1b[33m提示：推送 GitHub 完成后，请执行 pnpm run proxy:reset 重置代理，避免影响 Gitee 访问。\x1b[0m`);
}

/**
 * 重置全局 git 代理
 */
function resetProxy() {
  gitConfig('--global --unset http.proxy');
  gitConfig('--global --unset https.proxy');
  console.log('\x1b[32m✅ Git 代理已重置\x1b[0m');
}

/**
 * 查看当前代理状态
 */
function statusProxy() {
  const http = gitConfig('--global --get http.proxy');
  const https = gitConfig('--global --get https.proxy');
  if (http || https) {
    console.log(`\x1b[33m当前代理：http=${http || '未设置'}, https=${https || '未设置'}\x1b[0m`);
  } else {
    console.log('\x1b[32m当前无代理\x1b[0m');
  }
}

/* 命令分发 */
const action = process.argv[2];
switch (action) {
  case 'set':
    setProxy();
    break;
  case 'reset':
    resetProxy();
    break;
  case 'status':
    statusProxy();
    break;
  default:
    console.log('用法：');
    console.log('  pnpm run proxy:set              设置代理（默认端口 10808）');
    console.log('  pnpm run proxy:set -- --port 7890  自定义端口');
    console.log('  pnpm run proxy:reset            重置代理');
    console.log('  pnpm run proxy:status           查看代理状态');
    break;
}
