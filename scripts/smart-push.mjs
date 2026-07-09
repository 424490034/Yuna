#!/usr/bin/env node

/**
 * 智能推送脚本（跨平台）
 *
 * 自动判断目标平台，按需设置/重置代理：
 *   - all / gitee  → 直接推送（无需代理）
 *   - github       → 设置代理 → 推送 → 重置代理（无论成功失败都重置）
 *
 * 用法：
 *   pnpm push                     # 默认推 all（两边都推）
 *   pnpm push github              # 推 GitHub（自动代理）
 *   pnpm push gitee               # 推 Gitee
 *   pnpm push all                 # 推两边
 *   pnpm push github main         # 推 GitHub 的 main 分支
 *   pnpm push github --port 7890  # 推 GitHub，自定义代理端口
 *   pnpm push --tags              # 推送标签
 *
 * 退出码：0 成功，1 失败
 */

import { execSync, spawnSync } from 'node:child_process';

/* 默认代理端口 */
const DEFAULT_PROXY_PORT = 10808;

/**
 * 执行 shell 命令并返回输出（同步）
 * @param {string} cmd - 命令
 * @param {boolean} silent - 是否静默（不输出到控制台）
 * @returns {string} 输出内容
 */
function shell(cmd, silent = false) {
  const stdio = silent ? ['pipe', 'pipe', 'pipe'] : ['inherit', 'inherit', 'inherit'];
  try {
    const result = spawnSync(cmd, { shell: true, encoding: 'utf8', stdio });
    if (result.status !== 0) {
      return '';
    }
    return (result.stdout || '').trim();
  } catch {
    return '';
  }
}

/**
 * 执行 git 命令并返回输出（静默模式）
 * @param {string} args - git 子命令
 * @returns {string} 输出
 */
function gitQuiet(args) {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

/**
 * 设置全局 git 代理
 * @param {number} port - 代理端口
 */
function setProxy(port) {
  const proxyUrl = `http://127.0.0.1:${port}`;
  execSync(`git config --global http.proxy ${proxyUrl}`, { stdio: ['pipe', 'pipe', 'pipe'] });
  execSync(`git config --global https.proxy ${proxyUrl}`, { stdio: ['pipe', 'pipe', 'pipe'] });
  console.log(`\x1b[36m🔧 代理已设置: ${proxyUrl}\x1b[0m`);
}

/**
 * 重置全局 git 代理
 */
function resetProxy() {
  try {
    execSync('git config --global --unset http.proxy', { stdio: ['pipe', 'pipe', 'pipe'] });
  } catch {
    /* 代理未设置，忽略 */
  }
  try {
    execSync('git config --global --unset https.proxy', { stdio: ['pipe', 'pipe', 'pipe'] });
  } catch {
    /* 代理未设置，忽略 */
  }
  console.log('\x1b[36m🔧 代理已重置\x1b[0m');
}

/**
 * 解析命令行参数
 * @returns {{target: string, branch: string, extraArgs: string[], port: number}}
 */
function parseArgs() {
  const argv = process.argv.slice(2);
  let target = 'all';
  let branch = '';
  const extraArgs = [];
  let port = DEFAULT_PROXY_PORT;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && argv[i + 1]) {
      const p = parseInt(argv[i + 1], 10);
      if (!Number.isNaN(p) && p > 0 && p < 65536) {
        port = p;
      }
      i += 1;
    } else if (['all', 'github', 'gitee'].includes(arg)) {
      target = arg;
    } else if (arg.startsWith('-')) {
      extraArgs.push(arg);
    } else if (!branch) {
      branch = arg;
    } else {
      extraArgs.push(arg);
    }
  }

  return { target, branch, extraArgs, port };
}

/**
 * 执行推送
 * @param {string} target - 推送目标（all / github / gitee）
 * @param {string} branch - 分支名
 * @param {string[]} extraArgs - 额外参数（如 --tags）
 * @returns {boolean} 是否成功
 */
function doPush(target, branch, extraArgs) {
  const branchPart = branch ? ` ${branch}` : '';
  const extraPart = extraArgs.length > 0 ? ` ${extraArgs.join(' ')}` : '';
  const cmd = `git push ${target}${branchPart}${extraPart}`;
  console.log(`\x1b[37m📤 执行: ${cmd}\x1b[0m\n`);
  const result = spawnSync(cmd, { shell: true, stdio: 'inherit', encoding: 'utf8' });
  return result.status === 0;
}

/**
 * 主流程
 */
function main() {
  const { target, branch, extraArgs, port } = parseArgs();

  /* 检查远程是否存在 */
  const remoteUrl = gitQuiet(`remote get-url ${target}`);
  if (!remoteUrl) {
    console.error(`\x1b[31m❌ 远程 "${target}" 不存在，请先执行 pnpm run setup:remotes 配置远程仓库。\x1b[0m`);
    process.exit(1);
  }

  /* 判断是否需要代理 */
  const needsProxy = target === 'github' || target === 'all';

  if (needsProxy) {
    console.log(`\x1b[33m📡 目标 ${target} 可能需要代理访问 GitHub...\x1b[0m`);
  }

  /* 设置代理（github 或 all） */
  if (target === 'github') {
    setProxy(port);
  }

  /* 推送（try/finally 确保代理一定被重置） */
  let success = false;
  try {
    success = doPush(target, branch, extraArgs);
  } finally {
    /* github 推送后必须重置代理 */
    if (target === 'github') {
      resetProxy();
    }
  }

  /* 输出结果 */
  if (success) {
    console.log(`\n\x1b[32m✅ 推送成功: ${target}${branch ? `/${branch}` : ''}\x1b[0m`);
  } else {
    console.error(`\n\x1b[31m❌ 推送失败: ${target}${branch ? `/${branch}` : ''}\x1b[0m`);
    console.error('\x1b[33m提示：\x1b[0m');
    console.error('  1. 检查网络连接');
    if (target === 'github' || target === 'all') {
      console.error('  2. GitHub 访问可能需要代理，确认代理端口正确（当前 ' + port + '）');
      console.error('  3. 自定义端口：pnpm push github --port 7890');
    }
    console.error('  4. 检查远程仓库地址：git remote -v');
    process.exit(1);
  }
}

main();
