#!/usr/bin/env node

/**
 * 项目一键初始化脚本（跨平台）
 *
 * clone 仓库后执行一次，完成全部环境配置：
 *   1. 检查 Node.js / pnpm 版本
 *   2. 安装依赖
 *   3. 下载运行时二进制（uv / node / ffmpeg / ffprobe / ncmdump-go）
 *   4. 配置远程仓库（gitee / github / all）
 *   5. 启用 Husky git hooks
 *   6. 安装 git push 智能拦截（可选）
 *   7. 初始化 Pulse 引擎（拉取远程仓库 + 编译安装）
 *   8. 验证 Pulse CLI 已全局可用（降级兜底）
 *
 * 用法：
 *   pnpm run setup
 *   node scripts/setup.mjs
 *
 * 退出码：0 成功，1 失败
 */

import { execSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

/* 项目根目录 */
const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

/* 期望版本（从 .nvmrc 和 package.json 读取） */
const REQUIRED_NODE_MAJOR = 24;

/* 默认远程仓库地址 */
const DEFAULT_GITEE = 'https://gitee.com/xl424490034/yuan-platform.git';
const DEFAULT_GITHUB = 'https://github.com/424490034/yuan-platform.git';

/**
 * 获取命令版本号
 * @param {string} cmd - 命令名
 * @returns {string|null} 版本号
 */
function getVersion(cmd) {
  try {
    return execSync(`${cmd} --version`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch {
    return null;
  }
}

/**
 * 执行 git 命令（静默）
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
 * 交互式询问（带默认值）
 * @param {string} prompt - 提示语
 * @param {string} defaultValue - 默认值
 * @returns {Promise<string>} 用户输入
 */
async function ask(prompt, defaultValue) {
  const rl = createInterface({ input: stdin, output: stdout });
  const answer = await rl.question(`${prompt}（默认 ${defaultValue}）: `);
  rl.close();
  return answer.trim() || defaultValue;
}

/**
 * 步骤封装（带序号与颜色）
 * @param {number} step - 步骤序号
 * @param {string} title - 步骤标题
 * @param {() => boolean} fn - 执行函数，返回是否成功
 * @returns {boolean} 是否成功
 */
function step(stepNum, total, title, fn) {
  console.log(`\n\x1b[36m━━━ [${stepNum}/${total}] ${title} ━━━\x1b[0m\n`);
  try {
    return fn() !== false;
  } catch (e) {
    console.error(`\x1b[31m步骤 ${stepNum} 执行失败: ${e.message}\x1b[0m`);
    return false;
  }
}

/**
 * 检查 Node.js 版本
 * @returns {boolean} 是否满足要求
 */
function checkNode() {
  const version = getVersion('node');
  if (!version) {
    console.error('\x1b[31m❌ 未检测到 Node.js，请先安装 Node.js >= v24.13.0\x1b[0m');
    console.error('   下载地址：https://nodejs.org/');
    return false;
  }
  console.log(`Node.js 版本: ${version}`);

  const major = parseInt(version.replace('v', '').split('.')[0], 10);
  if (major < REQUIRED_NODE_MAJOR) {
    console.error(`\x1b[31m❌ Node.js 版本过低，要求 >= v${REQUIRED_NODE_MAJOR}.13.0\x1b[0m`);
    console.error('   请使用 nvm 切换：nvm install && nvm use');
    return false;
  }
  console.log('\x1b[32m✅ Node.js 版本满足要求\x1b[0m');
  return true;
}

/**
 * 检查 pnpm 版本
 * @returns {boolean} 是否满足要求
 */
function checkPnpm() {
  const version = getVersion('pnpm');
  if (!version) {
    console.error('\x1b[31m❌ 未检测到 pnpm，请先安装 pnpm >= 10.28.2\x1b[0m');
    console.error('   安装命令：npm install -g pnpm@10.28.2');
    return false;
  }
  console.log(`pnpm 版本: ${version}`);
  console.log('\x1b[32m✅ pnpm 已安装\x1b[0m');
  return true;
}

/**
 * 安装依赖
 * @returns {boolean} 是否成功
 */
function installDeps() {
  console.log('执行 pnpm run install:all（含 native 模块编译）...\n');
  const result = spawnSync('pnpm run install:all', { shell: true, stdio: 'inherit', cwd: ROOT });
  if (result.status !== 0) {
    console.error('\x1b[31m❌ 依赖安装失败\x1b[0m');
    return false;
  }
  console.log('\x1b[32m✅ 依赖安装完成\x1b[0m');
  return true;
}

/**
 * 下载运行时二进制（uv / node / ffmpeg / ffprobe / ncmdump-go）
 * @returns {boolean} 是否成功
 */
function downloadBinaries() {
  console.log('执行 pnpm run download:binaries...\n');
  const result = spawnSync('pnpm run download:binaries', { shell: true, stdio: 'inherit', cwd: ROOT });
  if (result.status !== 0) {
    console.error('\x1b[33m⚠️  二进制下载失败（不影响初始化，可稍后手动执行 pnpm run download:binaries）\x1b[0m');
    return false;
  }
  console.log('\x1b[32m✅ 运行时二进制下载完成\x1b[0m');
  return true;
}

/**
 * 配置远程仓库（交互式）
 * @returns {Promise<boolean>} 是否成功
 */
async function setupRemotes() {
  /* 检查是否在 git 仓库内 */
  const isRepo = gitQuiet('rev-parse --is-inside-work-tree');
  if (isRepo !== 'true') {
    console.error('\x1b[31m❌ 当前目录不是 git 仓库\x1b[0m');
    return false;
  }

  console.log('当前远程配置：');
  console.log(gitQuiet('remote -v') || '（无远程）');

  const giteeUrl = await ask('\n请输入 Gitee 仓库地址', DEFAULT_GITEE);
  const githubUrl = await ask('请输入 GitHub 仓库地址', DEFAULT_GITHUB);

  console.log('\n配置远程仓库...');

  /* gitee */
  const existingGitee = gitQuiet('remote get-url gitee');
  if (existingGitee) {
    gitQuiet(`remote set-url gitee ${giteeUrl}`);
    console.log(`\x1b[32m✅ gitee 已更新: ${giteeUrl}\x1b[0m`);
  } else {
    gitQuiet(`remote add gitee ${giteeUrl}`);
    console.log(`\x1b[32m✅ gitee 已添加: ${giteeUrl}\x1b[0m`);
  }

  /* github */
  const existingGithub = gitQuiet('remote get-url github');
  if (existingGithub) {
    gitQuiet(`remote set-url github ${githubUrl}`);
    console.log(`\x1b[32m✅ github 已更新: ${githubUrl}\x1b[0m`);
  } else {
    gitQuiet(`remote add github ${githubUrl}`);
    console.log(`\x1b[32m✅ github 已添加: ${githubUrl}\x1b[0m`);
  }

  /* all 聚合远程 */
  gitQuiet('remote remove all');
  gitQuiet(`remote add all ${giteeUrl}`);
  gitQuiet(`remote set-url --add --push all ${giteeUrl}`);
  gitQuiet(`remote set-url --add --push all ${githubUrl}`);
  console.log('\x1b[32m✅ all 已配置（push → gitee + github）\x1b[0m');

  console.log('\n最终远程配置：');
  console.log(gitQuiet('remote -v'));
  return true;
}

/**
 * 启用 Husky
 * @returns {boolean} 是否成功
 */
function setupHusky() {
  /* husky install 的核心作用是设置 git config core.hooksPath=.husky，
     而非创建 .husky 目录。因此以 core.hooksPath 是否已正确指向 .husky
     作为是否需要重新执行的判断依据 */
  const currentHooksPath = gitQuiet('config --get core.hooksPath');
  if (currentHooksPath === '.husky') {
    console.log('core.hooksPath 已指向 .husky，无需重复执行 husky install');
  } else {
    console.log('core.hooksPath 未设置或非 .husky，执行 husky install...');
    const result = spawnSync('pnpm exec husky install', { shell: true, stdio: 'inherit', cwd: ROOT });
    if (result.status !== 0) {
      console.error('\x1b[33m⚠️  Husky 启用失败，git hooks 不会生效\x1b[0m');
      return false;
    }
  }

  /* 检查 pre-commit 是否存在 */
  const huskyDir = join(ROOT, '.husky');
  const preCommit = join(huskyDir, 'pre-commit');
  if (!existsSync(preCommit)) {
    console.log('pre-commit hook 不存在，创建中...');
    spawnSync('pnpm exec husky add .husky/pre-commit "pnpm exec lint-staged"', {
      shell: true,
      stdio: 'inherit',
      cwd: ROOT,
    });
  }

  console.log('\x1b[32m✅ Husky 已启用（提交前自动校验 rules:check + docs:lint + lint + typecheck）\x1b[0m');
  return true;
}

/**
 * 初始化 ci/ Pulse 引擎 — 子模块拉取 + 编译安装
 *
 * 覆盖场景：
 *   - 有 .gitmodules 且 ci/ 已注册：git submodule update（拉取最新）
 *   - 有 .gitmodules 但 ci/ 未拉取：git submodule update --init（克隆）
 *   - 无 .gitmodules（非子模块项目）：直接 clone 远程仓库
 *   然后执行 pnpm install → build → npm link
 *
 * @returns {boolean} 是否成功
 */
function initSubmodules() {
  const ciDir = join(ROOT, 'ci');
  const REMOTE_URL = 'https://gitee.com/xl424490034/pulse.git';

  /* === 获取/更新源代码 === */
  if (existsSync(join(ROOT, '.gitmodules'))) {
    /* 有 .gitmodules → 使用标准子模块命令 */
    const isInitialized = existsSync(join(ciDir, '.git'));
    if (isInitialized) {
      console.log('ci/ 子模块已注册，拉取最新代码...\n');
      const result = spawnSync('git submodule update --remote --depth 1', {
        shell: true, stdio: 'inherit', cwd: ROOT,
      });
      if (result.status !== 0) {
        console.error('\x1b[33m⚠️  ci/ 拉取失败，继续使用本地代码\x1b[0m');
      }
    } else {
      console.log('ci/ 子模块未初始化，从远程克隆...\n');
      const result = spawnSync('git submodule update --init --depth 1', {
        shell: true, stdio: 'inherit', cwd: ROOT,
      });
      if (result.status !== 0) {
        console.error('\x1b[31m❌ ci/ 子模块初始化失败，请手动执行:\n' +
          '   git submodule update --init --depth 1\x1b[0m');
        return false;
      }
      console.log('\x1b[32m✅ ci/ 子模块已克隆\x1b[0m');
    }
  } else {
    /* 无 .gitmodules → 直接 clone（非子模块项目使用） */
    if (existsSync(ciDir)) {
      console.log('ci/ 目录已存在，跳过克隆');
    } else {
      console.log('克隆 Pulse 引擎...\n');
      const result = spawnSync(`git clone --depth 1 ${REMOTE_URL} ci`, {
        shell: true, stdio: 'inherit', cwd: ROOT,
      });
      if (result.status !== 0) {
        console.error('\x1b[31m❌ ci/ 克隆失败，请检查网络或手动执行:\n' +
          `   git clone --depth 1 ${REMOTE_URL} ci\x1b[0m`);
        return false;
      }
      console.log('\x1b[32m✅ ci/ 已克隆\x1b[0m');
    }
  }

  /* === 安装依赖 + 编译 + npm link === */
  console.log('\n安装 Pulse 依赖...\n');
  let result = spawnSync('pnpm install', { shell: true, stdio: 'inherit', cwd: ciDir });
  if (result.status !== 0) {
    console.error('\x1b[31m❌ Pulse 依赖安装失败\x1b[0m');
    return false;
  }

  console.log('\n编译 Pulse TypeScript...\n');
  result = spawnSync('pnpm run build', { shell: true, stdio: 'inherit', cwd: ciDir });
  if (result.status !== 0) {
    console.error('\x1b[31m❌ Pulse 编译失败（请检查 ci/src/ 下 TypeScript 代码）\x1b[0m');
    return false;
  }

  console.log('\n注册全局 pulse 命令（npm link）...\n');
  result = spawnSync('npm link', { shell: true, stdio: 'inherit', cwd: ciDir });
  if (result.status !== 0) {
    console.error('\x1b[31m❌ npm link 失败，请手动执行: cd ci && npm link\x1b[0m');
    return false;
  }

  console.log('\x1b[32m✅ ci/ 已就绪，Pulse CLI 全局可用（pulse --help）\x1b[0m');
  return true;
}

/**
 * 验证 Pulse CLI 已可用（降级兜底）
 *
 * 注：编译 + npm link 已在 initSubmodules 中完成，此函数仅作为
 * 步骤 7 跳过时的二次确认。若 pulse 尚未注册，则在此执行编译和 link。
 *
 * @returns {boolean} 是否成功
 */
function setupPulse() {
  /* 尝试检查 pulse 是否已全局注册 */
  try {
    const pulseVer = execSync('pulse --version', {
      encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
    console.log(`\x1b[32m✅ Pulse CLI 已验证（${pulseVer}）\x1b[0m`);
    return true;
  } catch {
    /* pulse 未注册 → 降级处理 */
  }

  const ciDir = join(ROOT, 'ci');
  if (!existsSync(ciDir)) {
    console.log('\x1b[33m⚠️  ci/ 目录不存在，跳过 Pulse CLI 安装\x1b[0m');
    return true;
  }

  console.log('\x1b[33m⚠️  Pulse 未在步骤 7 中安装，在此降级处理...\x1b[0m');
  console.log('编译 Pulse TypeScript...\n');
  let result = spawnSync('pnpm run build', { shell: true, stdio: 'inherit', cwd: ciDir });
  if (result.status !== 0) {
    console.error('\x1b[31m❌ Pulse 编译失败\x1b[0m');
    return false;
  }

  console.log('\n注册全局 pulse 命令（npm link）...\n');
  result = spawnSync('npm link', { shell: true, stdio: 'inherit', cwd: ciDir });
  if (result.status !== 0) {
    console.error('\x1b[31m❌ npm link 失败，请手动执行: cd ci && npm link\x1b[0m');
    return false;
  }

  console.log('\x1b[32m✅ Pulse CLI 已全局安装（可用 pulse --help）\x1b[0m');

  /* 执行 idea init（默认走国内镜像加速） */
  console.log('初始化 Pulse 工作流（idea init）...\n');
  result = spawnSync('idea init . --yes --overwrite', {
    shell: true,
    stdio: 'inherit',
    cwd: ROOT,
    env: {
      ...process.env,
      PULSE_NPM_REGISTRY: 'https://registry.npmmirror.com',
    },
  });
  if (result.status !== 0) {
    console.error('\x1b[33m⚠️  Pulse 初始化未完全成功，可稍后手动执行:\x1b[0m');
    console.error('   $env:PULSE_NPM_REGISTRY="https://registry.npmmirror.com"');
    console.error('   pulse init . --yes --overwrite');
  } else {
    console.log('\x1b[32m✅ Pulse 工作流初始化完成\x1b[0m');
  }

  return true;
}

/**
 * 主流程
 */
async function main() {
  console.log('\x1b[36m╔══════════════════════════════════════════╗');
  console.log('║   猿平台 - 项目环境一键初始化           ║');
  console.log('║   OpenSpec + Superpowers + SDD 工作流    ║');
  console.log('╚══════════════════════════════════════════╝\x1b[0m');

  const TOTAL = 8;
  let success = true;

  /* 步骤 1：环境检查 */
  if (!step(1, TOTAL, '环境检查', () => checkNode() && checkPnpm())) {
    success = false;
  }

  /* 步骤 2：安装依赖 */
  if (success && !step(2, TOTAL, '安装依赖', installDeps)) {
    success = false;
  }

  /* 步骤 3：下载运行时二进制（失败不阻断，仅告警） */
  if (success) {
    step(3, TOTAL, '下载运行时二进制', downloadBinaries);
  }

  /* 步骤 4：配置远程仓库 */
  if (success) {
    /* step 不支持 async，这里特殊处理 */
    console.log(`\n\x1b[36m━━━ [4/${TOTAL}] 配置远程仓库 ━━━\x1b[0m\n`);
    if (!(await setupRemotes())) {
      success = false;
    }
  }

  /* 步骤 5：启用 Husky */
  if (success && !step(5, TOTAL, '启用 Husky git hooks', setupHusky)) {
    success = false;
  }

  /* 步骤 6：安装 git push 智能拦截 */
  if (success) {
    console.log(`\n\x1b[36m━━━ [6/${TOTAL}] git push 智能拦截（可选） ━━━\x1b[0m`);
    const result = spawnSync('node scripts/install-git-alias.mjs', {
      shell: true,
      stdio: 'inherit',
      cwd: ROOT,
    });
    if (result.status !== 0) {
      console.log('\x1b[33m⚠️  git push 智能拦截安装跳过（不影响正常使用，仍可用 pnpm push）\x1b[0m');
    }
  }

  /* 步骤 7：初始化 Pulse 引擎（拉取远程仓库 + 编译安装） */
  if (success && !step(7, TOTAL, '初始化 Pulse 引擎（拉取远程仓库 + 编译安装）', initSubmodules)) {
    success = false;
  }

  /* 步骤 8：验证 Pulse CLI 已全局可用（降级兜底） */
  if (success && !step(8, TOTAL, '验证 Pulse CLI 已全局可用（降级兜底）', setupPulse)) {
    success = false;
  }

  /* 输出结果 */
  console.log('');
  if (success) {
    console.log('\x1b[32m╔══════════════════════════════════════════╗');
    console.log('║   ✅ 初始化完成！                         ║');
    console.log('╚══════════════════════════════════════════╝x1b[0m\n');
    console.log('\x1b[37m常用命令：\x1b[0m');
    console.log('  pulse --help            # Pulse 工作流 CLI');
    console.log('  pnpm run start          # 启动开发服务器');
    console.log('  pnpm push               # 智能推送（自动代理）');
    console.log('  pnpm push github        # 推送 GitHub（自动代理）');
    console.log('  pnpm run rules:check    # 检查规范源');
    console.log('  pnpm run docs:lint      # 检查文档完整性');
    console.log('  pnpm run docs:dashboard # 查看子任务完成度\n');
  } else {
    console.error('\x1b[31m❌ 初始化失败，请检查上述错误信息\x1b[0m');
    process.exit(1);
  }
}

await main();
