#!/usr/bin/env node

/**
 * 智能推送脚本（跨平台）—— 双平台双向同步版
 *
 * 核心目标：保证 GitHub 与 Gitee 的代码始终一致。
 *
 * 流程（默认开启同步，--no-sync 可紧急跳过）：
 *   1. 同步阶段：拉取 github / gitee 两个远程 → 检测目标分支与两侧是否分叉
 *      - 某侧已包含在本地（是本地祖先）→ 跳过
 *      - 某侧领先本地或与本地分叉 → 自动 git merge --no-edit 合并到本地
 *        （merge 不会重写历史，合并后两侧都能 fast-forward，无需强推）
 *      - 合并冲突 → 中止并回滚，提示用 --no-sync 紧急绕过
 *   2. 推送阶段：无论目标指定为 all/github/gitee，都推送到两个远程，保证一致
 *   3. 校验阶段：重新拉取两侧，确认 github/<分支> == gitee/<分支> == 本地 HEAD
 *
 * 代理处理：github 相关操作（fetch / push）探测本地代理端口，可用则通过
 * `git -c http.proxy=... -c https.proxy=...` 内联注入代理，不修改全局配置。
 *
 * 用法：
 *   pnpm push                     # 双向同步并推送两边
 *   pnpm push github              # 双向同步后推送两边（含 GitHub 代理）
 *   pnpm push gitee               # 双向同步后推送两边
 *   pnpm push github main         # 同步 main 分支后推送两边
 *   pnpm push github --port 7890  # 自定义 GitHub 代理端口
 *   pnpm push --tags              # 同步并推送标签到两边
 *   pnpm push --no-sync           # 跳过同步/校验，仅推指定目标（紧急用，会破坏双端一致）
 *
 * 退出码：0 成功，1 失败
 */

import { execSync, spawnSync } from 'node:child_process';

/* 默认代理端口 */
const DEFAULT_PROXY_PORT = 10808;

/**
 * 执行 git 命令并返回输出（静默模式）
 * @param {string} args - git 子命令
 * @returns {string} 输出（失败返回空字符串）
 */
function gitQuiet(args) {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

/**
 * 执行 git 命令并判断是否成功（静默）
 * @param {string} args - git 子命令
 * @returns {boolean} 是否成功
 */
function gitOk(args) {
  try {
    execSync(`git ${args}`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    return true;
  } catch {
    return false;
  }
}

/**
 * 生成 git 内联代理参数前缀
 *
 * 使用 `git -c http.proxy=... -c https.proxy=...` 按命令注入代理，
 * 不修改全局 ~/.gitconfig（避免权限问题与代理残留）。
 * @param {number} port - 代理端口
 * @returns {string} git 参数前缀（末尾带空格）
 */
function proxyArgsPrefix(port) {
  const proxyUrl = `http://127.0.0.1:${port}`;
  return `-c http.proxy=${proxyUrl} -c https.proxy=${proxyUrl} `;
}

/**
 * 解析命令行参数
 * @returns {{target: string, branch: string, extraArgs: string[], port: number, noSync: boolean}}
 */
function parseArgs() {
  const argv = process.argv.slice(2);
  let target = 'all';
  let branch = '';
  const extraArgs = [];
  let port = DEFAULT_PROXY_PORT;
  let noSync = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && argv[i + 1]) {
      const p = parseInt(argv[i + 1], 10);
      if (!Number.isNaN(p) && p > 0 && p < 65536) {
        port = p;
      }
      i += 1;
    } else if (arg === '--no-sync') {
      noSync = true;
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

  return { target, branch, extraArgs, port, noSync };
}

/**
 * 获取某远程上目标分支的最新提交
 * @param {string} remote - 远程名（github / gitee）
 * @param {string} branch - 分支名
 * @returns {string} 提交 hash（分支不存在返回空字符串）
 */
function remoteBranchTip(remote, branch) {
  return gitQuiet(`rev-parse -q --verify refs/remotes/${remote}/${branch}`);
}

/**
 * 判断 ancestor 是否为 descendant 的祖先（含相等）
 * @param {string} ancestor - 祖先提交
 * @param {string} descendant - 后代提交
 * @returns {boolean}
 */
function isAncestor(ancestor, descendant) {
  return gitOk(`merge-base --is-ancestor ${ancestor} ${descendant}`);
}

/**
 * 判断本地代理端口是否可用
 *
 * 部分环境（如可直连 GitHub）无需代理。若代理端口未运行仍强设全局代理，
 * 会导致原本可用的推送失败，故先探测端口，可用才走代理。
 * @param {number} port - 代理端口
 * @returns {boolean} 是否可用
 */
function isProxyAvailable(port) {
  try {
    const probe = `
      const net = require('node:net');
      const s = net.connect(${port}, '127.0.0.1');
      const done = (code) => { try { s.destroy(); } catch {} process.exit(code); };
      s.setTimeout(1500);
      s.once('connect', () => done(0));
      s.once('error', () => done(1));
      s.once('timeout', () => done(1));
    `;
    const result = spawnSync(process.execPath, ['-e', probe], { encoding: 'utf8', timeout: 4000 });
    return result.status === 0;
  } catch {
    return false;
  }
}

/**
 * 在代理可选包裹下执行操作（github 相关操作按需注入内联代理）
 * @param {number} port - 代理端口
 * @param {Function} fn - 要执行的回调（接收代理参数前缀）
 * @returns {boolean} 回调是否成功
 */
function withProxy(port, fn) {
  if (isProxyAvailable(port)) {
    console.log(`\x1b[36m🔧 使用本地代理: 127.0.0.1:${port}\x1b[0m`);
    return fn(proxyArgsPrefix(port));
  }
  console.log('\x1b[33m⚠️  未检测到本地代理端口，尝试直连 GitHub。\x1b[0m');
  return fn('');
}

/**
 * 拉取指定远程（github 按需注入内联代理）
 * @param {string} remote - 远程名
 * @param {number} port - 代理端口
 * @returns {boolean} 是否成功
 */
function fetchRemote(remote, port) {
  const run = (proxyPrefix) => {
    const result = spawnSync(`git ${proxyPrefix}fetch ${remote}`, { shell: true, stdio: 'inherit', encoding: 'utf8' });
    return result.status === 0;
  };
  if (remote === 'github') {
    return withProxy(port, run);
  }
  return run('');
}

/**
 * 推送指定远程（github 按需注入内联代理）
 * @param {string} remote - 远程名
 * @param {string} refPart - 要推送的引用（如 " main" 或 ""）
 * @param {string} extraPart - 额外参数（如 " --tags"）
 * @param {number} port - 代理端口
 * @returns {boolean} 是否成功
 */
function pushToRemote(remote, refPart, extraPart, port) {
  const run = (proxyPrefix) => {
    const cmd = `git ${proxyPrefix}push ${remote}${refPart}${extraPart}`;
    console.log(`\x1b[37m📤 执行: git push ${remote}${refPart}${extraPart}\x1b[0m\n`);
    const result = spawnSync(cmd, { shell: true, stdio: 'inherit', encoding: 'utf8' });
    return result.status === 0;
  };
  if (remote === 'github') {
    return withProxy(port, run);
  }
  return run('');
}

/**
 * 同步阶段：拉取两侧远程，并将目标分支与两侧自动统一到本地
 *
 * 合并策略（保证两侧都能 fast-forward，全程无需强推）：
 *   - 某侧是本地祖先 → 已包含，跳过
 *   - 否则自动 git merge --no-edit（领先本地会 fast-forward，分叉则生成合并提交）
 * @param {string} branch - 目标分支
 * @param {number} port - 代理端口
 */
function unifyBranch(branch, port) {
  console.log('\n━━━ ① 同步阶段：拉取并统一双端 ━━━\n');

  if (!fetchRemote('github', port)) {
    console.error('\x1b[31m❌ 拉取 GitHub 失败（请检查代理与网络）。\x1b[0m');
    process.exit(1);
  }
  if (!fetchRemote('gitee', port)) {
    console.error('\x1b[31m❌ 拉取 Gitee 失败（请检查网络）。\x1b[0m');
    process.exit(1);
  }

  for (const remote of ['github', 'gitee']) {
    const tip = remoteBranchTip(remote, branch);
    if (!tip) {
      console.log(`ℹ️  分支 ${branch} 在 ${remote} 上尚不存在，跳过合并（推送时将新建）。`);
      continue;
    }
    if (isAncestor(tip, 'HEAD')) {
      console.log(`✅ ${remote}/${branch} 已包含在本地，无需合并。`);
      continue;
    }
    console.log(`🔀 自动合并 ${remote}/${branch}（${tip.slice(0, 7)}）到本地...`);
    const result = spawnSync(`git merge --no-edit ${remote}/${branch}`, { shell: true, stdio: 'inherit', encoding: 'utf8' });
    if (result.status !== 0) {
      /* 合并冲突：回滚并提示 */
      spawnSync('git merge --abort', { shell: true, stdio: 'inherit', encoding: 'utf8' });
      console.error(`\x1b[31m❌ 合并 ${remote}/${branch} 产生冲突，已自动回滚。\x1b[0m`);
      console.error('   请手动处理分叉（如 git rebase / git merge），或使用 pnpm push --no-sync 紧急绕过（不保证双端一致）。');
      process.exit(1);
    }
  }
}

/**
 * 校验阶段：重新拉取两侧，确认 github/<分支> == gitee/<分支> == 本地 HEAD
 * @param {string} branch - 目标分支
 * @param {number} port - 代理端口
 * @returns {boolean} 是否一致
 */
function verifySync(branch, port) {
  console.log('\n━━━ ③ 校验阶段：确认双端一致 ━━━\n');

  if (!fetchRemote('github', port) || !fetchRemote('gitee', port)) {
    console.error('\x1b[31m❌ 校验时拉取远程失败，无法确认双端一致。\x1b[0m');
    return false;
  }

  const gh = remoteBranchTip('github', branch);
  const ge = remoteBranchTip('gitee', branch);
  const head = gitQuiet('rev-parse HEAD');

  console.log(`  github/${branch} = ${gh}`);
  console.log(`  gitee/${branch}  = ${ge}`);
  console.log(`  本地 HEAD        = ${head}`);

  if (gh && ge && gh === ge && gh === head) {
    console.log('\n\x1b[32m✅ GitHub 与 Gitee 已完全一致。\x1b[0m');
    return true;
  }
  console.error('\n\x1b[31m❌ 双端尚未一致，请检查推送结果。\x1b[0m');
  return false;
}

/**
 * 主流程
 */
function main() {
  const { target, branch, extraArgs, port, noSync } = parseArgs();

  /* 检查两个远程是否存在 */
  for (const remote of ['gitee', 'github']) {
    if (!gitQuiet(`remote get-url ${remote}`)) {
      console.error(`\x1b[31m❌ 远程 "${remote}" 不存在，请先执行 pnpm run setup:remotes 配置远程仓库。\x1b[0m`);
      process.exit(1);
    }
  }

  /* 确定目标分支（未指定时取当前分支；纯 --tags 推送不涉及分支） */
  const tagsOnly = extraArgs.includes('--tags') && !branch;
  let branchToSync = branch;
  if (!tagsOnly && !branchToSync) {
    branchToSync = gitQuiet('rev-parse --abbrev-ref HEAD');
    if (!branchToSync || branchToSync === 'HEAD') {
      console.error('\x1b[31m❌ 无法确定当前分支（可能处于 detached HEAD），请显式指定分支。\x1b[0m');
      process.exit(1);
    }
  }

  console.log(`\x1b[37m🎯 目标: ${target}，分支: ${branchToSync || '（仅标签）'}，同步模式: ${noSync ? '已关闭(--no-sync)' : '开启'}\x1b[0m\n`);

  /* ① 同步阶段：统一双端到本地 */
  if (!noSync && branchToSync) {
    unifyBranch(branchToSync, port);
  } else if (!noSync) {
    console.log('（仅标签推送，跳过分支同步）');
  }

  /* ② 推送阶段：无论目标如何都推两侧，保证一致 */
  console.log('\n━━━ ② 推送阶段 ━━━\n');
  const refPart = branchToSync ? ` ${branchToSync}` : '';
  const extraPart = extraArgs.length > 0 ? ` ${extraArgs.join(' ')}` : '';

  let pushOk = pushToRemote('github', refPart, extraPart, port);
  if (!pushToRemote('gitee', refPart, extraPart, port)) {
    pushOk = false;
  }

  if (!pushOk) {
    console.error('\x1b[31m❌ 推送失败。\x1b[0m');
    console.error('\x1b[33m提示：\x1b[0m');
    console.error('  1. 检查网络连接与远程地址：git remote -v');
    console.error('  2. GitHub 访问可能需要代理，确认端口正确（当前 ' + port + '，可 --port 7890 指定）');
    console.error('  3. 紧急场景可 pnpm push --no-sync 仅推指定目标（不保证双端一致）');
    process.exit(1);
  }

  /* ③ 校验阶段：确认双端一致 */
  if (!noSync && branchToSync) {
    if (!verifySync(branchToSync, port)) {
      process.exit(1);
    }
  }

  console.log(`\n\x1b[32m✅ 推送完成: ${target}${branchToSync ? `/${branchToSync}` : ''}（GitHub 与 Gitee 已同步）\x1b[0m`);
}

main();
