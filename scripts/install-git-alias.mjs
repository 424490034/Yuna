#!/usr/bin/env node

/**
 * git push → pnpm push 自动拦截安装/卸载脚本（跨平台）
 *
 * 原理：在 shell 配置文件中定义 git() 函数，拦截 push 子命令
 *   - git push        → pnpm push（智能推送，自动代理）
 *   - git push github → pnpm push github
 *   - 其他 git 命令    → 不受影响
 *
 * 安全保障：
 *   - 仅在含 package.json 且有 push 脚本的项目目录内拦截
 *   - 可通过 git.exe push 或 command git push 绕过
 *   - 幂等设计，重复安装不会重复添加
 *
 * 用法：
 *   pnpm run setup:alias       # 安装
 *   pnpm run setup:unalias     # 卸载
 *
 * 支持 Shell：
 *   - Windows PowerShell（$PROFILE）
 *   - Bash / Git Bash（~/.bashrc）
 *   - Zsh（~/.zshrc）
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

/* 标记块（用于幂等检测与卸载） */
const BEGIN_MARKER = '>>> yuan-platform git-push-alias >>>';
const END_MARKER = '<<< yuan-platform git-push-alias <<<';

/**
 * Bash / Zsh 的 git 拦截函数内容
 *
 * 仅在同时满足以下条件时拦截：
 *   1. 在 git 仓库内（git rev-parse --show-toplevel 成功）
 *   2. 仓库根目录存在 scripts/smart-push.mjs（本项目特征文件）
 *
 * 其他项目不受影响
 * @returns {string} 函数定义
 */
function getBashFunction() {
  return `# ${BEGIN_MARKER}
git() {
  if [ "$1" = "push" ]; then
    local _root
    _root=$(command git rev-parse --show-toplevel 2>/dev/null)
    if [ -n "$_root" ] && [ -f "$_root/scripts/smart-push.mjs" ]; then
      pnpm push "$\{@:2\}"
      return $?
    fi
  fi
  command git "$@"
}
# ${END_MARKER}`;
}

/**
 * PowerShell 的 git 拦截函数内容
 *
 * 仅在同时满足以下条件时拦截：
 *   1. 在 git 仓库内（git rev-parse --show-toplevel 成功）
 *   2. 仓库根目录存在 scripts/smart-push.mjs（本项目特征文件）
 *
 * 其他项目不受影响
 * @returns {string} 函数定义
 */
function getPowerShellFunction() {
  return `# ${BEGIN_MARKER}
function git {
  if ($args[0] -eq 'push') {
    $_root = git.exe rev-parse --show-toplevel 2>$null
    if ($_root -and (Test-Path "$_root/scripts/smart-push.mjs")) {
      pnpm push @($args | Select-Object -Skip 1)
      return
    }
  }
  git.exe @args
}
# ${END_MARKER}`;
}

/**
 * 检测当前 Shell 类型与配置文件路径
 * @returns {{shell: string, configPath: string, configContent: string}[]} 配置文件列表
 */
function detectShellConfigs() {
  const home = homedir();
  const configs = [];

  /* PowerShell（Windows） */
  const psProfile = join(home, 'Documents', 'PowerShell', 'Microsoft.PowerShell_profile.ps1');
  const psProfileLegacy = join(home, 'Documents', 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1');
  for (const p of [psProfile, psProfileLegacy]) {
    if (existsSync(p)) {
      configs.push({ shell: 'PowerShell', configPath: p });
    }
  }

  /* Bash（Git Bash / Linux / Mac） */
  const bashrc = join(home, '.bashrc');
  if (existsSync(bashrc)) {
    configs.push({ shell: 'Bash', configPath: bashrc });
  }

  /* Zsh（Mac 默认） */
  const zshrc = join(home, '.zshrc');
  if (existsSync(zshrc)) {
    configs.push({ shell: 'Zsh', configPath: zshrc });
  }

  return configs;
}

/**
 * 检查配置文件是否已安装标记
 * @param {string} configPath - 配置文件路径
 * @returns {boolean} 是否已安装
 */
function isInstalled(configPath) {
  if (!existsSync(configPath)) return false;
  const content = readFileSync(configPath, 'utf8');
  return content.includes(BEGIN_MARKER);
}

/**
 * 安装拦截函数到指定配置文件
 * @param {{shell: string, configPath: string}} config - 配置信息
 */
function installToConfig(config) {
  const { shell, configPath } = config;

  /* 确保目录存在 */
  const dir = dirname(configPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  /* 读取现有内容 */
  let content = '';
  if (existsSync(configPath)) {
    content = readFileSync(configPath, 'utf8');
  }

  /* 获取对应 shell 的函数定义 */
  const func = shell === 'PowerShell' ? getPowerShellFunction() : getBashFunction();

  /* 追加到文件末尾（确保前面有换行） */
  const newContent = content.endsWith('\n') || content.length === 0 ? content : content + '\n';
  writeFileSync(configPath, newContent + '\n' + func + '\n', 'utf8');

  console.log(`\x1b[32m✅ ${shell} 拦截函数已安装到: ${configPath}\x1b[0m`);
}

/**
 * 从指定配置文件卸载拦截函数
 * @param {string} configPath - 配置文件路径
 * @returns {boolean} 是否成功移除
 */
function uninstallFromConfig(configPath) {
  if (!existsSync(configPath)) return false;
  const content = readFileSync(configPath, 'utf8');

  /* 正则匹配标记块（含前后可能的空行） */
  const regex = new RegExp(`\\n?# ${BEGIN_MARKER.replace(/[>]/g, '\\>')}[\\s\\S]*?# ${END_MARKER.replace(/[<]/g, '\\<')}\\n?`, 'g');
  const newContent = content.replace(regex, '');

  if (newContent === content) {
    return false;
  }

  writeFileSync(configPath, newContent, 'utf8');
  console.log(`\x1b[32m✅ 已从 ${configPath} 移除拦截函数\x1b[0m`);
  return true;
}

/**
 * 主流程
 */
async function main() {
  const isUninstall = process.argv.includes('--uninstall');

  console.log('\x1b[36m━━━ git push 智能拦截配置 ━━━\x1b[0m\n');

  if (isUninstall) {
    /* 卸载模式 */
    console.log('正在卸载...\n');
    const configs = detectShellConfigs();
    if (configs.length === 0) {
      console.log('\x1b[33m未检测到任何 shell 配置文件，无需卸载。\x1b[0m');
      process.exit(0);
    }
    let removed = 0;
    for (const config of configs) {
      if (isInstalled(config.configPath)) {
        if (uninstallFromConfig(config.configPath)) removed += 1;
      }
    }
    if (removed === 0) {
      console.log('\x1b[33m未找到已安装的拦截函数。\x1b[0m');
    } else {
      console.log(`\n\x1b[32m✅ 已从 ${removed} 个配置文件移除拦截函数\x1b[0m`);
      console.log('\x1b[33m请重启终端使更改生效。\x1b[0m');
    }
    process.exit(0);
  }

  /* 安装模式 */
  const configs = detectShellConfigs();

  if (configs.length === 0) {
    console.log('\x1b[33m⚠️  未自动检测到 shell 配置文件。');
    console.log('请手动将以下内容添加到您的 shell 配置文件中：\x1b[0m\n');

    /* 默认显示 Bash 函数 */
    console.log(getBashFunction());
    console.log('\n');
    process.exit(0);
  }

  /* 检查哪些已安装 */
  const pending = configs.filter((c) => !isInstalled(c.configPath));
  const already = configs.filter((c) => isInstalled(c.configPath));

  if (already.length > 0) {
    for (const c of already) {
      console.log(`\x1b[33m⏭️  ${c.shell} 已安装（${c.configPath}），跳过\x1b[0m`);
    }
  }

  if (pending.length === 0) {
    console.log('\n\x1b[32m✅ 所有检测到的 shell 配置均已安装拦截函数，无需重复操作\x1b[0m');
    process.exit(0);
  }

  /* 列出待安装项 */
  console.log('检测到以下 shell 配置文件：\n');
  for (let i = 0; i < pending.length; i++) {
    console.log(`  ${i + 1}. ${pending[i].shell} → ${pending[i].configPath}`);
  }
  console.log('');

  /* 询问用户确认 */
  const rl = createInterface({ input: stdin, output: stdout });
  const answer = await rl.question('是否安装 git push 智能拦截？（输入 y 确认，其他跳过）: ');
  rl.close();

  if (answer.trim().toLowerCase() !== 'y') {
    console.log('\x1b[33m已跳过安装。您仍可使用 pnpm push 进行智能推送。\x1b[0m');
    process.exit(0);
  }

  /* 执行安装 */
  console.log('\n正在安装...\n');
  for (const config of pending) {
    installToConfig(config);
  }

  console.log(`\n\x1b[32m╔══════════════════════════════════════════╗`);
  console.log(`║   ✅ 安装完成！请重启终端使配置生效       ║`);
  console.log(`╚══════════════════════════════════════════╝\x1b[0m\n`);

  console.log('\x1b[37m安装后效果：\x1b[0m');
  console.log('  git push          → 自动转为 pnpm push（智能推送）');
  console.log('  git push github   → 自动代理推送 GitHub');
  console.log('  git push gitee    → 推送 Gitee');
  console.log('  git commit / pull → 不受影响\n');

  console.log('\x1b[37m卸载命令：\x1b[0m');
  console.log('  pnpm run setup:unalias\n');
}

await main();
